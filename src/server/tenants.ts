import { prisma } from "@/lib/prisma";
import { ROLE_TEMPLATES } from "@/lib/permissions";
import { audit } from "@/server/audit";
import type { Tenant } from "@/generated/prisma/client";

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/;

export interface CreateTenantInput {
  name: string;
  slug: string;
  actorUserId: string;
}

// Creates a tenant with branding row and the default role templates, in one
// transaction, with a platform-level audit entry.
export async function createTenant(input: CreateTenantInput): Promise<Tenant> {
  const slug = input.slug.trim().toLowerCase();
  if (!SLUG_PATTERN.test(slug)) {
    throw new Error(
      "Slug must be lowercase letters, numbers, and hyphens (2-63 chars).",
    );
  }
  const name = input.name.trim();
  if (!name) throw new Error("Tenant name is required.");

  return prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: {
        name,
        slug,
        branding: { create: { storefrontName: name } },
        roles: {
          create: ROLE_TEMPLATES.map((template) => ({
            name: template.name,
            description: template.description,
            permissions: template.permissions,
            isSystem: true,
          })),
        },
      },
    });
    await audit(
      {
        actorUserId: input.actorUserId,
        action: "tenant.created",
        entityType: "Tenant",
        entityId: tenant.id,
        newValue: { name, slug },
      },
      tx,
    );
    return tenant;
  });
}

export async function setTenantStatus(
  tenantId: string,
  status: "ACTIVE" | "SUSPENDED",
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: tenantId },
    });
    if (tenant.status === status) return;
    await tx.tenant.update({ where: { id: tenantId }, data: { status } });
    await audit(
      {
        actorUserId,
        action:
          status === "SUSPENDED" ? "tenant.suspended" : "tenant.reactivated",
        entityType: "Tenant",
        entityId: tenantId,
        oldValue: { status: tenant.status },
        newValue: { status },
      },
      tx,
    );
  });
}

export async function addTenantDomain(
  tenantId: string,
  domain: string,
  actorUserId: string,
): Promise<void> {
  const normalized = domain.trim().toLowerCase();
  if (!normalized || normalized.includes("/") || normalized.includes(" ")) {
    throw new Error("Enter a bare domain name, e.g. order.fyfmedical.com");
  }
  await prisma.$transaction(async (tx) => {
    await tx.tenantDomain.create({
      data: { tenantId, domain: normalized },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "tenant.domain_added",
        entityType: "TenantDomain",
        newValue: { domain: normalized },
      },
      tx,
    );
  });
}
