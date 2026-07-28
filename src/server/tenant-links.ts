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
  const [platform, staffMemberships, customerMemberships] = await Promise.all([
    prisma.platformMembership.findUnique({ where: { userId } }),
    prisma.tenantStaffMembership.findMany({
      where: { userId, status: "ACTIVE", tenant: { status: "ACTIVE" } },
      include: { tenant: { include: { domains: true } } },
    }),
    prisma.customerMembership.findMany({
      where: {
        userId,
        status: "ACTIVE",
        organization: { tenant: { status: "ACTIVE" } },
      },
      include: {
        organization: {
          include: { tenant: { include: { domains: true } } },
        },
      },
    }),
  ]);
  const links: TenantLink[] = staffMemberships.map((membership) => ({
    tenantName: `${membership.tenant.name} — Tenant Admin`,
    url: `${tenantBaseUrl(membership.tenant, currentHost)}/admin`,
  }));
  const seen = new Set(links.map((l) => l.url));
  for (const membership of customerMemberships) {
    const url = `${tenantBaseUrl(membership.organization.tenant, currentHost)}/portal`;
    if (!seen.has(url)) {
      seen.add(url);
      links.push({
        tenantName: `${membership.organization.tenant.name} — Customer Portal`,
        url,
      });
    }
  }
  return { platform: Boolean(platform), tenants: links };
}
