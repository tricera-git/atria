import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import {
  resolveCustomerPermissions,
  type CustomerPermissionKey,
} from "@/lib/customer-permissions";
import { getAuthContext } from "@/server/context";
import { getActiveTenant, type TenantWithBranding } from "@/server/tenant-context";
import type {
  CustomerMembership,
  CustomerOrganization,
  User,
} from "@/generated/prisma/client";

// Active-organization selector (codex §2.2). The chosen org id lives in a
// cookie but is NEVER trusted: every request re-validates that the current
// user holds an active membership in that org within the current tenant.

export const ACTIVE_ORG_COOKIE = "fyf_active_org";

export type CustomerMembershipWithOrg = CustomerMembership & {
  organization: CustomerOrganization;
};

export interface CustomerContext {
  user: User;
  tenant: TenantWithBranding;
  memberships: CustomerMembershipWithOrg[];
  membership: CustomerMembershipWithOrg;
  organization: CustomerOrganization;
  permissions: Set<string>;
  can(permission: CustomerPermissionKey): boolean;
}

export const getCustomerMemberships = cache(
  async (): Promise<CustomerMembershipWithOrg[] | null> => {
    const auth = await getAuthContext();
    if (!auth) return null;
    const tenant = await getActiveTenant();
    if (!tenant) return null;
    return prisma.customerMembership.findMany({
      where: {
        userId: auth.user.id,
        status: "ACTIVE",
        organization: { tenantId: tenant.id },
      },
      include: { organization: true },
      orderBy: { createdAt: "asc" },
    });
  },
);

export const getCustomerContext = cache(
  async (): Promise<CustomerContext | null> => {
    const auth = await getAuthContext();
    if (!auth) return null;
    const tenant = await getActiveTenant();
    if (!tenant || tenant.status !== "ACTIVE") return null;
    const memberships = (await getCustomerMemberships()) ?? [];
    if (memberships.length === 0) return null;

    const cookieStore = await cookies();
    const requestedOrgId = cookieStore.get(ACTIVE_ORG_COOKIE)?.value;
    const membership =
      memberships.find((m) => m.customerOrgId === requestedOrgId) ??
      memberships[0];

    const permissions = resolveCustomerPermissions(
      membership.role,
      membership.permissionGrants,
      membership.permissionRevokes,
    );
    return {
      user: auth.user,
      tenant,
      memberships,
      membership,
      organization: membership.organization,
      permissions,
      can: (permission) => permissions.has(permission),
    };
  },
);

export async function requireCustomer(
  permission?: CustomerPermissionKey,
): Promise<CustomerContext> {
  const auth = await getAuthContext();
  if (!auth) redirect("/login");
  const ctx = await getCustomerContext();
  if (!ctx) redirect("/?error=no_access");
  if (permission && !ctx.can(permission)) {
    throw new Error("You do not have permission to perform this action.");
  }
  return ctx;
}

// Switch the active organization. Validates membership before setting the
// cookie; all pricing/cart/loyalty context derives from this (codex §2.2).
export async function setActiveOrganization(orgId: string): Promise<void> {
  const memberships = await getCustomerMemberships();
  const membership = memberships?.find((m) => m.customerOrgId === orgId);
  if (!membership) throw new Error("You do not belong to that organization.");
  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_ORG_COOKIE, orgId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
}

export async function requestMeta() {
  const headerStore = await headers();
  return {
    ipAddress: headerStore.get("x-forwarded-for")?.split(",")[0].trim() ?? null,
    userAgent: headerStore.get("user-agent"),
  };
}
