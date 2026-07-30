import { redirect } from "next/navigation";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { resolvePermissions, type PermissionKey } from "@/lib/permissions";
import { getCurrentSession } from "@/server/auth/session";
import { getActiveTenant, type TenantWithBranding } from "./tenant-context";
import type {
  PlatformMembership,
  StaffRole,
  TenantStaffMembership,
  User,
  UserSession,
} from "@/generated/prisma/client";

// Every guard re-validates from the database on each request (codex §2.3):
// authenticated user → membership → role/permission → object tenant scope.
// UI visibility is never the authorization boundary.

export class ForbiddenError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export const getAuthContext = cache(
  async (): Promise<{ user: User; session: UserSession } | null> =>
    getCurrentSession(),
);

export async function requireUser(): Promise<{
  user: User;
  session: UserSession;
}> {
  const auth = await getAuthContext();
  if (!auth) redirect("/login");
  return auth;
}

// ─── Platform layer ──────────────────────────────────────────────────────────

export async function requirePlatformAdmin(): Promise<{
  user: User;
  membership: PlatformMembership;
}> {
  const { user } = await requireUser();
  const membership = await prisma.platformMembership.findUnique({
    where: { userId: user.id },
  });
  if (!membership) redirect("/login?error=forbidden");
  return { user, membership };
}

// ─── Tenant staff layer ──────────────────────────────────────────────────────

export interface StaffContext {
  user: User;
  tenant: TenantWithBranding;
  membership: TenantStaffMembership & { role: StaffRole };
  permissions: Set<string>;
  can(permission: PermissionKey): boolean;
}

export const getStaffContext = cache(
  async (): Promise<StaffContext | null> => {
    const auth = await getAuthContext();
    if (!auth) return null;
    const tenant = await getActiveTenant();
    if (!tenant) return null;
    const membership = await prisma.tenantStaffMembership.findUnique({
      where: {
        tenantId_userId: { tenantId: tenant.id, userId: auth.user.id },
      },
      include: { role: true },
    });
    if (!membership || membership.status !== "ACTIVE") return null;
    const permissions = resolvePermissions(
      membership.role.permissions,
      membership.permissionGrants,
      membership.permissionRevokes,
    );
    return {
      user: auth.user,
      tenant,
      membership,
      permissions,
      can: (permission) => permissions.has(permission),
    };
  },
);

// Guard for tenant admin pages/actions. Redirects anonymous users to login;
// rejects non-staff and missing permissions.
export async function requireTenantStaff(
  permission?: PermissionKey,
): Promise<StaffContext> {
  const auth = await getAuthContext();
  if (!auth) redirect("/login");
  const ctx = await getStaffContext();
  if (!ctx) {
    // Signed in but not staff on this tenant (e.g. a platform-only or
    // customer account): route to the landing page, which lists where this
    // account can actually go, instead of surfacing a raw error.
    redirect("/?error=no_access");
  }
  if (ctx.tenant.status !== "ACTIVE") {
    throw new ForbiddenError("This tenant is currently suspended.");
  }
  if (permission && !ctx.can(permission)) {
    throw new ForbiddenError(
      "You do not have permission to perform this action.",
    );
  }
  return ctx;
}

// View-page guard where more than one role legitimately has read access
// (e.g. pricing screens are viewable by Sales, editable only with
// pricing:control). Mutating actions must keep single-permission guards.
export async function requireTenantStaffAny(
  ...permissions: PermissionKey[]
): Promise<StaffContext> {
  const ctx = await requireTenantStaff();
  if (permissions.length && !permissions.some((key) => ctx.can(key))) {
    throw new ForbiddenError(
      "You do not have permission to view this page.",
    );
  }
  return ctx;
}
