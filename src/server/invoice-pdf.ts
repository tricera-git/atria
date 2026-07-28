import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { prisma } from "@/lib/prisma";

// PDF order document (codex §27): tenant branding, addresses, line detail
// with discounts, totals, payment summary. Lot data joins in Phase F when
// fulfillment assigns lots.

interface AddressJson {
  label?: string;
  contactName?: string | null;
  address1?: string;
  address2?: string | null;
  city?: string;
  state?: string;
  postalCode?: string;
}

function addressLines(address: AddressJson | null): string[] {
  if (!address) return ["—"];
  return [
    address.contactName ?? "",
    address.address1 ?? "",
    address.address2 ?? "",
    [address.city, address.state, address.postalCode].filter(Boolean).join(", "),
  ].filter(Boolean);
}

export async function renderInvoicePdf(
  tenantId: string,
  orderId: string,
): Promise<Uint8Array> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, tenantId },
    include: {
      tenant: { include: { branding: true } },
      organization: true,
      items: true,
      payments: { include: { paymentMethod: true } },
    },
  });
  if (!order) throw new Error("Order not found.");

  const pdf = await PDFDocument.create();
  let page = pdf.addPage([612, 792]); // US Letter
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.12, 0.16);
  const gray = rgb(0.45, 0.5, 0.55);
  let y = 740;

  const text = (
    value: string,
    x: number,
    options: { size?: number; isBold?: boolean; color?: ReturnType<typeof rgb> } = {},
  ) => {
    page.drawText(value, {
      x,
      y,
      size: options.size ?? 10,
      font: options.isBold ? bold : font,
      color: options.color ?? ink,
    });
  };
  const newline = (step = 14) => {
    y -= step;
    if (y < 60) {
      page = pdf.addPage([612, 792]);
      y = 740;
    }
  };

  const storefront =
    order.tenant.branding?.storefrontName ?? order.tenant.name;
  text(storefront, 50, { size: 20, isBold: true });
  newline(18);
  if (order.tenant.branding?.supportEmail) {
    text(order.tenant.branding.supportEmail, 50, { color: gray });
  }
  text(`INVOICE #${order.orderNumber}`, 420, { size: 14, isBold: true });
  newline(14);
  text(order.placedAt.toISOString().slice(0, 10), 420, { color: gray });
  if (order.poNumber) {
    newline(14);
    text(`PO: ${order.poNumber}`, 420, { color: gray });
  }
  newline(30);

  text("BILL TO", 50, { size: 8, isBold: true, color: gray });
  text("SHIP TO", 320, { size: 8, isBold: true, color: gray });
  newline(13);
  const startY = y;
  text(order.organization.legalName, 50, { isBold: true });
  newline(13);
  for (const line of addressLines(order.billingAddress as AddressJson)) {
    text(line, 50);
    newline(13);
  }
  const billBottom = y;
  y = startY;
  text(order.organization.legalName, 320, { isBold: true });
  y -= 13;
  for (const line of addressLines(order.shippingAddress as AddressJson)) {
    text(line, 320);
    y -= 13;
  }
  y = Math.min(y, billBottom);
  newline(22);

  // Line items table
  text("SKU", 50, { size: 8, isBold: true, color: gray });
  text("ITEM", 130, { size: 8, isBold: true, color: gray });
  text("QTY", 370, { size: 8, isBold: true, color: gray });
  text("UNIT", 420, { size: 8, isBold: true, color: gray });
  text("TOTAL", 500, { size: 8, isBold: true, color: gray });
  newline(6);
  page.drawLine({
    start: { x: 50, y },
    end: { x: 562, y },
    thickness: 0.5,
    color: gray,
  });
  newline(14);
  for (const item of order.items) {
    const snapshot = item.priceSnapshot as {
      baseSource?: string;
      quantityRule?: { name: string } | null;
      promotions?: { name: string }[];
    } | null;
    text(item.skuCode, 50, { size: 9 });
    text(item.name.slice(0, 40), 130, { size: 9 });
    text(String(item.quantity), 370, { size: 9 });
    text(`$${Number(item.unitPrice).toFixed(2)}`, 420, { size: 9 });
    text(`$${Number(item.lineTotal).toFixed(2)}`, 500, { size: 9 });
    const notes: string[] = [];
    if (snapshot?.baseSource === "NEGOTIATED") notes.push("negotiated price");
    if (snapshot?.baseSource === "TIER") notes.push("tier price");
    if (snapshot?.quantityRule) notes.push(snapshot.quantityRule.name);
    for (const promo of snapshot?.promotions ?? []) notes.push(promo.name);
    if (notes.length) {
      newline(11);
      text(notes.join(" · "), 130, { size: 7.5, color: gray });
    }
    newline(15);
  }
  page.drawLine({
    start: { x: 50, y },
    end: { x: 562, y },
    thickness: 0.5,
    color: gray,
  });
  newline(16);

  const totalRow = (label: string, value: string, isBold = false) => {
    text(label, 420, { size: 10, isBold });
    text(value, 500, { size: 10, isBold });
    newline(14);
  };
  totalRow("Subtotal", `$${Number(order.subtotal).toFixed(2)}`);
  totalRow(
    "Shipping",
    order.freeShipping ? "FREE" : `$${Number(order.shippingTotal).toFixed(2)}`,
  );
  totalRow("Tax", `$${Number(order.taxTotal).toFixed(2)}`);
  if (Number(order.creditApplied) > 0) {
    totalRow("Store credit", `-$${Number(order.creditApplied).toFixed(2)}`);
  }
  totalRow("Total", `$${Number(order.total).toFixed(2)}`, true);
  newline(8);

  const captured = order.payments.find((p) => p.status === "CAPTURED");
  if (captured) {
    text(
      `Paid via ${captured.paymentMethod?.label ?? "saved method"}${
        captured.gatewayTransactionId
          ? ` — transaction ${captured.gatewayTransactionId}`
          : ""
      }`,
      50,
      { size: 9, color: gray },
    );
    newline(14);
  }
  if (order.tenant.branding?.legalFooter) {
    newline(10);
    text(order.tenant.branding.legalFooter.slice(0, 110), 50, {
      size: 8,
      color: gray,
    });
  }

  return pdf.save();
}
