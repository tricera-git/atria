// Customer-side permission registry (codex §6). Same model as staff
// permissions: role templates hold granular keys; individual memberships can
// carry grant/revoke overrides. Location Managers are additionally limited to
// the location ids on their membership.
import type { CustomerRoleType } from "@/generated/prisma/client";

export const CUSTOMER_PERMISSIONS = {
  "account:manage": "Account settings",
  "users:manage": "Invite & manage users",
  "locations:manage": "Manage locations",
  "addresses:manage": "Manage addresses",
  "payment_methods:manage": "Manage payment methods",
  "payment_methods:use": "Use approved payment methods",
  "orders:place": "Place orders",
  "orders:view": "View orders & history",
  "invoices:view": "View invoices & payments",
  "credit:view": "View store credit",
  "loyalty:view": "View loyalty",
} as const;

export type CustomerPermissionKey = keyof typeof CUSTOMER_PERMISSIONS;

export const ALL_CUSTOMER_PERMISSIONS = Object.keys(
  CUSTOMER_PERMISSIONS,
) as CustomerPermissionKey[];

export const CUSTOMER_ROLE_LABELS: Record<CustomerRoleType, string> = {
  OWNER_ADMIN: "Owner / Admin",
  PURCHASER: "Purchaser",
  FINANCE: "Finance / AP",
  VIEW_ONLY: "View Only",
  LOCATION_MANAGER: "Location Manager",
};

export const CUSTOMER_ROLE_TEMPLATES: Record<
  CustomerRoleType,
  CustomerPermissionKey[]
> = {
  OWNER_ADMIN: ALL_CUSTOMER_PERMISSIONS,
  PURCHASER: [
    "orders:place",
    "orders:view",
    "payment_methods:use",
    "loyalty:view",
  ],
  FINANCE: [
    "invoices:view",
    "orders:view",
    "payment_methods:manage",
    "payment_methods:use",
    "credit:view",
  ],
  VIEW_ONLY: ["orders:view"],
  LOCATION_MANAGER: [
    "orders:place",
    "orders:view",
    "payment_methods:use",
    "addresses:manage",
  ],
};

export function resolveCustomerPermissions(
  role: CustomerRoleType,
  grants: string[] = [],
  revokes: string[] = [],
): Set<string> {
  const effective = new Set<string>([
    ...CUSTOMER_ROLE_TEMPLATES[role],
    ...grants,
  ]);
  for (const key of revokes) effective.delete(key);
  return effective;
}
