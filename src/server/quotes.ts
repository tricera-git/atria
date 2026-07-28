import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { sendMail } from "@/server/mail";
import { skuVisibilityWhere } from "@/server/catalog-eligibility";
import { getActiveCart, setCartItem } from "@/server/cart";

// Quotes / preloaded carts (codex §30): a staff user or sales rep prepares a
// cart for a customer; the customer reviews at CURRENT prices and checks out
// themselves. Deliberately simple — not an accounting quote engine. Historic
// quote prices are never reused (§26.2 semantics apply on load).

export async function createQuote(input: {
  tenantId: string;
  customerOrgId: string;
  createdById: string;
  message?: string;
  items: { skuId: string; quantity: number }[];
  baseUrl: string;
}): Promise<{ id: string }> {
  const items = input.items.filter((item) => item.quantity > 0);
  if (items.length === 0) throw new Error("Add at least one item.");

  const quote = await prisma.$transaction(async (tx) => {
    const organization = await tx.customerOrganization.findFirst({
      where: { id: input.customerOrgId, tenantId: input.tenantId },
    });
    if (!organization) throw new Error("Customer not found.");
    for (const item of items) {
      const sku = await tx.productSKU.findFirst({
        where: { id: item.skuId, tenantId: input.tenantId },
      });
      if (!sku) throw new Error("SKU not found.");
    }
    const created = await tx.quote.create({
      data: {
        tenantId: input.tenantId,
        customerOrgId: input.customerOrgId,
        createdById: input.createdById,
        message: input.message?.trim() || null,
        items: { create: items },
      },
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.createdById,
        action: "quote.created",
        entityType: "Quote",
        entityId: created.id,
        newValue: { customerOrgId: input.customerOrgId, items: items.length },
      },
      tx,
    );
    return created;
  });

  // Email every Owner/Admin + Purchaser of the organization (§30 step 4)
  const [staff, recipients] = await Promise.all([
    prisma.user.findUnique({ where: { id: input.createdById } }),
    prisma.customerMembership.findMany({
      where: {
        customerOrgId: input.customerOrgId,
        status: "ACTIVE",
        role: { in: ["OWNER_ADMIN", "PURCHASER"] },
      },
      include: { user: true },
    }),
  ]);
  const tenant = await prisma.tenant.findUnique({
    where: { id: input.tenantId },
    include: { branding: true },
  });
  const storefront = tenant?.branding?.storefrontName ?? tenant?.name ?? "";
  for (const recipient of recipients) {
    await sendMail({
      to: recipient.user.email,
      subject: `${staff?.name ?? "Our team"} at ${storefront} prepared an order for you`,
      text: `${staff?.name ?? "Our team"} at ${storefront} prepared an order for you — review & checkout:\n${input.baseUrl}/portal/quotes/${quote.id}`,
      tenantId: input.tenantId,
    });
  }
  return { id: quote.id };
}

export async function listOpenQuotes(tenantId: string, customerOrgId: string) {
  return prisma.quote.findMany({
    where: { tenantId, customerOrgId, status: "OPEN" },
    include: {
      createdBy: true,
      items: { include: { sku: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

// Loads a quote into the customer's active cart at current prices and
// eligibility. Unavailable items are skipped and reported.
export async function acceptQuote(input: {
  tenantId: string;
  customerOrgId: string;
  quoteId: string;
  userId: string;
}): Promise<string[]> {
  const quote = await prisma.quote.findFirst({
    where: {
      id: input.quoteId,
      tenantId: input.tenantId,
      customerOrgId: input.customerOrgId,
      status: "OPEN",
    },
    include: { items: { include: { sku: true } } },
  });
  if (!quote) throw new Error("Quote not found or already used.");

  const skipped: string[] = [];
  for (const item of quote.items) {
    const visible = await prisma.productSKU.findFirst({
      where: {
        ...skuVisibilityWhere(input.tenantId, input.customerOrgId),
        id: item.skuId,
      },
    });
    if (!visible) {
      skipped.push(item.sku.name);
      continue;
    }
    const active = await getActiveCart(
      input.tenantId,
      input.customerOrgId,
      input.userId,
    );
    const existing = active.items.find((i) => i.skuId === item.skuId);
    await setCartItem(
      input.tenantId,
      input.customerOrgId,
      input.userId,
      item.skuId,
      (existing?.quantity ?? 0) + item.quantity,
    );
  }
  await prisma.quote.update({
    where: { id: quote.id },
    data: { status: "ACCEPTED" },
  });
  await audit({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    action: "quote.accepted",
    entityType: "Quote",
    entityId: quote.id,
    metadata: { skipped },
  });
  return skipped;
}

export async function cancelQuote(
  tenantId: string,
  quoteId: string,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const quote = await tx.quote.findFirst({
      where: { id: quoteId, tenantId, status: "OPEN" },
    });
    if (!quote) throw new Error("Open quote not found.");
    await tx.quote.update({
      where: { id: quote.id },
      data: { status: "CANCELLED" },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "quote.cancelled",
        entityType: "Quote",
        entityId: quote.id,
      },
      tx,
    );
  });
}
