import { headers } from "next/headers";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { parseHost } from "@/lib/host";
import type { Tenant, TenantBranding } from "@/generated/prisma/client";

export type TenantWithBranding = Tenant & { branding: TenantBranding | null };

export async function resolveTenantFromHost(
  host: string,
): Promise<TenantWithBranding | null> {
  const parsed = parseHost(host);
  if (parsed.kind === "none") return null;
  if (parsed.kind === "slug") {
    return prisma.tenant.findUnique({
      where: { slug: parsed.value },
      include: { branding: true },
    });
  }
  const domain = await prisma.tenantDomain.findUnique({
    where: { domain: parsed.value },
    include: { tenant: { include: { branding: true } } },
  });
  return domain?.tenant ?? null;
}

// Per-request memoized tenant for the current host. All tenant-scoped pages
// and actions derive tenant context from here — never from client input.
export const getActiveTenant = cache(
  async (): Promise<TenantWithBranding | null> => {
    const headerStore = await headers();
    const host = headerStore.get("host");
    if (!host) return null;
    return resolveTenantFromHost(host);
  },
);
