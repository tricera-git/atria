// Granular tenant-staff permission registry.
// The UI groups permissions into understandable controls (codex §4.2), but
// authorization always checks individual keys server-side.

export const PERMISSIONS = {
  "customers:manage": "Customer Management",
  "customers:approve": "Customer Approval",
  "catalog:manage": "Catalog Management",
  "inventory:manage": "Inventory Management",
  "pricing:control": "Price Control",
  "fulfillment:manage": "Fulfillment",
  "refunds:manage": "Refunds",
  "store_credit:manage": "Store Credit",
  "loyalty:manage": "Loyalty Management",
  "reports:view": "Reporting",
  "sales_orders:manage": "Sales Orders",
  "quotes:manage": "Quotes",
  "automations:manage": "Automations",
  "api_keys:manage": "API Credentials",
  "webhooks:manage": "Webhooks",
  "settings:manage": "Tenant Settings",
  "staff:manage": "Staff Management",
  "impersonation:use": "Impersonation",
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as PermissionKey[];

export function isPermissionKey(value: string): value is PermissionKey {
  return value in PERMISSIONS;
}

// Default role templates seeded into every new tenant. Roles are templates,
// not rigid buckets — tenant admins may edit them or override per staff user.
export const ROLE_TEMPLATES: {
  name: string;
  description: string;
  permissions: PermissionKey[];
}[] = [
  {
    name: "Super Admin",
    description: "All tenant permissions",
    permissions: ALL_PERMISSIONS,
  },
  {
    name: "Operations",
    description:
      "Customer approval, service, fulfillment, catalog, pricing, returns, store credit",
    permissions: [
      "customers:manage",
      "customers:approve",
      "catalog:manage",
      "inventory:manage",
      "pricing:control",
      "fulfillment:manage",
      "refunds:manage",
      "store_credit:manage",
      "loyalty:manage",
      "reports:view",
    ],
  },
  {
    name: "Sales",
    description:
      "Assigned accounts, rep-entered orders, quotes/preloaded carts, sales analytics",
    permissions: ["sales_orders:manage", "quotes:manage", "reports:view"],
  },
  {
    name: "Accounting",
    description:
      "Transactions, invoices, payments, refunds, store credit, financial reporting",
    permissions: ["refunds:manage", "store_credit:manage", "reports:view"],
  },
];

// Effective permissions = role permissions + per-user grants − per-user revokes.
export function resolvePermissions(
  rolePermissions: string[],
  grants: string[] = [],
  revokes: string[] = [],
): Set<string> {
  const effective = new Set([...rolePermissions, ...grants]);
  for (const key of revokes) effective.delete(key);
  return effective;
}
