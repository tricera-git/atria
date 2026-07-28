"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Flat 16px stroke icons (feather-style), keyed by name. Kept inline so the
// sidebar has zero icon dependencies.
const ICONS: Record<string, React.ReactNode> = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  orders: (
    <>
      <path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" />
      <path d="M3.3 8.3L12 13l8.7-4.7" />
      <path d="M12 13v8" />
    </>
  ),
  customers: (
    <>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  applications: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 13h8M8 17h5" />
    </>
  ),
  loyalty: (
    <path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2-6.2 3.2L7 14.2 2 9.3l6.9-1L12 2z" />
  ),
  sales: (
    <>
      <rect x="2" y="7" width="20" height="14" rx="2" />
      <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
      <path d="M2 13h20" />
    </>
  ),
  catalog: (
    <>
      <path d="M12 2l9 4.9v10.2L12 22l-9-4.9V6.9L12 2z" />
      <path d="M12 22V12" />
      <path d="M3 6.9L12 12l9-5.1" />
    </>
  ),
  products: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18M9 21V9" />
    </>
  ),
  pricing: (
    <>
      <path d="M20.6 13.4L11 3.8A2 2 0 0 0 9.6 3H4a1 1 0 0 0-1 1v5.6c0 .5.2 1 .6 1.4l9.6 9.6a2 2 0 0 0 2.8 0l4.6-4.6a2 2 0 0 0 0-2.6z" />
      <circle cx="7.5" cy="7.5" r="1" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
    </>
  ),
  roles: (
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  ),
  onboarding: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18" />
      <path d="M9 21V9" />
      <path d="M13 13h4M13 17h4" />
    </>
  ),
  policies: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M9 15l2 2 4-4" />
    </>
  ),
  audit: (
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="M21 21l-4.3-4.3" />
    </>
  ),
  automations: (
    <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
  ),
  integrations: (
    <>
      <path d="M9 3v4a2 2 0 0 1-2 2H3" />
      <path d="M15 21v-4a2 2 0 0 1 2-2h4" />
      <path d="M21 9h-4a2 2 0 0 1-2-2V3" />
      <path d="M3 15h4a2 2 0 0 1 2 2v4" />
    </>
  ),
};

function Icon({ name }: { name: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4 shrink-0"
      aria-hidden
    >
      {ICONS[name]}
    </svg>
  );
}

interface NavChild {
  href: string;
  label: string;
  icon: string;
}

interface NavItem {
  href?: string;
  label: string;
  icon: string;
  children?: NavChild[];
}

const NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: "dashboard" },
  { href: "/admin/orders", label: "Orders", icon: "orders" },
  {
    href: "/admin/customers",
    label: "Customers",
    icon: "customers",
    children: [
      { href: "/admin/applications", label: "Applications", icon: "applications" },
      { href: "/admin/loyalty", label: "Loyalty", icon: "loyalty" },
      { href: "/admin/sales", label: "Sales", icon: "sales" },
    ],
  },
  {
    label: "Catalog",
    icon: "catalog",
    children: [
      { href: "/admin/catalog", label: "Products", icon: "products" },
      { href: "/admin/pricing", label: "Price Rules", icon: "pricing" },
    ],
  },
  {
    href: "/admin/settings",
    label: "Settings",
    icon: "settings",
    children: [
      { href: "/admin/staff", label: "Users", icon: "users" },
      { href: "/admin/roles", label: "Roles & Permissions", icon: "roles" },
      { href: "/admin/settings/onboarding", label: "Onboarding", icon: "onboarding" },
      { href: "/admin/settings/policies", label: "Policies", icon: "policies" },
      { href: "/admin/settings/automations", label: "Automations", icon: "automations" },
      { href: "/admin/settings/integrations", label: "Integrations", icon: "integrations" },
      { href: "/admin/audit", label: "Audit Log", icon: "audit" },
    ],
  },
];

export function AdminNav() {
  const pathname = usePathname();

  // Longest matching href wins so /admin/settings/policies highlights
  // "Policies", not "Settings" (and /admin doesn't match everything).
  const allHrefs = NAV.flatMap((item) => [
    ...(item.href ? [item.href] : []),
    ...(item.children?.map((child) => child.href) ?? []),
  ]);
  const activeHref = allHrefs
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0];

  const rowClass = (href: string | undefined, indent: boolean) =>
    `flex items-center gap-2.5 rounded-md py-2 text-sm ${
      indent ? "pl-9 pr-3" : "px-3"
    } ${
      href && href === activeHref
        ? "bg-slate-900 font-medium text-white"
        : "text-slate-700 hover:bg-slate-100"
    }`;

  return (
    <nav className="flex-1 space-y-0.5 p-2">
      {NAV.map((item) => (
        <div key={item.label}>
          {item.href ? (
            <Link href={item.href} className={rowClass(item.href, false)}>
              <Icon name={item.icon} />
              {item.label}
            </Link>
          ) : (
            <div className="flex items-center gap-2.5 px-3 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <Icon name={item.icon} />
              {item.label}
            </div>
          )}
          {item.children?.map((child) => (
            <Link
              key={child.href}
              href={child.href}
              className={rowClass(child.href, true)}
            >
              <Icon name={child.icon} />
              {child.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
