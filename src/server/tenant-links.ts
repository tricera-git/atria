import { prisma } from "@/lib/prisma";

export interface TenantLink {
  tenantName: string;
  url: string;
}

// Builds an absolute URL for a tenant's site: verified primary custom domain
// when configured, otherwise the <slug>.localhost dev host on the current port.
export function tenantBaseUrl(
  tenant: {
    slug: string;
    domains?: { domain: string; isPrimary: boolean; verifiedAt: Date | null }[];
  },
  currentHost: string,
): string {
  const primary = tenant.domains?.find((d) => d.isPrimary && d.verifiedAt);
  if (primary) return `https://${primary.domain}`;
  const port = currentHost.includes(":") ? `:${currentHost.split(":")[1]}` : "";
  return `http://${tenant.slug}.localhost${port}`;
}

// Where can this user go? Used to route users who signed in on a host their
// account has no access to (e.g. tenant staff signing in on the bare domain).
export async function accessLinksForUser(
  userId: string,
  currentHost: string,
): Promise<{ platform: boolean; tenants: TenantLink[] }> {
  const [platform, memberships] = await Promise.all([
    prisma.platformMembership.findUnique({ where: { userId } }),
    prisma.tenantStaffMembership.findMany({
      where: { userId, status: "ACTIVE", tenant: { status: "ACTIVE" } },
      include: { tenant: { include: { domains: true } } },
    }),
  ]);
  return {
    platform: Boolean(platform),
    tenants: memberships.map((membership) => ({
      tenantName: membership.tenant.name,
      url: `${tenantBaseUrl(membership.tenant, currentHost)}/admin`,
    })),
  };
}
