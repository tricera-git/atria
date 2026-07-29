"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  SquaresFourIcon,
  ReceiptIcon,
  UsersIcon,
  FileTextIcon,
  MedalIcon,
  ChartLineUpIcon,
  PackageIcon,
  StorefrontIcon,
  TagIcon,
  GearIcon,
  UserIcon,
  ShieldIcon,
  RowsIcon,
  ClipboardTextIcon,
  LightningIcon,
  PlugsIcon,
  MagnifyingGlassIcon,
  CoinsIcon,
  ChartBarIcon,
  TruckIcon,
  type Icon,
} from "@phosphor-icons/react";

// Admin navigation in the Atriva design language: white sidebar, 13px rows,
// Phosphor icons, blue active state. Grouping (Customers ▸ …, Catalog ▸ …,
// Settings ▸ …) is intentional and overrides the flat nav in the mockups.

interface NavChild {
  href: string;
  label: string;
  icon: Icon;
}

interface NavItem {
  href?: string;
  label: string;
  icon: Icon;
  children?: NavChild[];
}

const NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: SquaresFourIcon },
  { href: "/admin/orders", label: "Orders", icon: ReceiptIcon },
  { href: "/admin/reports", label: "Reports", icon: ChartBarIcon },
  {
    href: "/admin/customers",
    label: "Customers",
    icon: UsersIcon,
    children: [
      { href: "/admin/applications", label: "Applications", icon: FileTextIcon },
      { href: "/admin/loyalty", label: "Loyalty", icon: MedalIcon },
      { href: "/admin/sales", label: "Sales", icon: ChartLineUpIcon },
      { href: "/admin/sales/commissions", label: "Commissions", icon: CoinsIcon },
    ],
  },
  {
    label: "Catalog",
    icon: PackageIcon,
    children: [
      { href: "/admin/catalog", label: "Products", icon: StorefrontIcon },
      { href: "/admin/pricing", label: "Price Rules", icon: TagIcon },
      { href: "/admin/purchasing", label: "Purchasing", icon: TruckIcon },
    ],
  },
  {
    href: "/admin/settings",
    label: "Settings",
    icon: GearIcon,
    children: [
      { href: "/admin/staff", label: "Users", icon: UserIcon },
      { href: "/admin/roles", label: "Roles & Permissions", icon: ShieldIcon },
      { href: "/admin/settings/onboarding", label: "Onboarding", icon: RowsIcon },
      { href: "/admin/settings/policies", label: "Policies", icon: ClipboardTextIcon },
      { href: "/admin/settings/automations", label: "Automations", icon: LightningIcon },
      { href: "/admin/settings/integrations", label: "Integrations", icon: PlugsIcon },
      { href: "/admin/audit", label: "Audit Log", icon: MagnifyingGlassIcon },
    ],
  },
];

// Longest matching href wins so nested pages highlight their own entry.
export function activeNavHref(pathname: string): string | undefined {
  const allHrefs = NAV.flatMap((item) => [
    ...(item.href ? [item.href] : []),
    ...(item.children?.map((child) => child.href) ?? []),
  ]);
  return allHrefs
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0];
}

// Breadcrumb labels for the topbar, derived from the nav registry.
export function navTrailFor(pathname: string): string[] {
  for (const item of NAV) {
    for (const child of item.children ?? []) {
      if (pathname === child.href || pathname.startsWith(`${child.href}/`)) {
        return [item.label, child.label];
      }
    }
  }
  for (const item of NAV) {
    if (
      item.href &&
      (pathname === item.href || pathname.startsWith(`${item.href}/`)) &&
      item.href !== "/admin"
    ) {
      return [item.label];
    }
  }
  return ["Dashboard"];
}

export function AdminNav() {
  const pathname = usePathname();
  const activeHref = activeNavHref(pathname);

  const rowClass = (href: string | undefined, indent: boolean) =>
    `flex items-center gap-3 rounded-md py-2 text-[13px] transition-colors ${
      indent ? "pl-8 pr-3" : "px-3"
    } ${
      href && href === activeHref
        ? "bg-brand-bg/60 font-medium text-brand-blue"
        : "text-brand-muted hover:bg-gray-50 hover:text-brand-ink"
    }`;

  return (
    <nav className="no-scrollbar flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
      {NAV.map((item) => {
        const ItemIcon = item.icon;
        return (
          <div key={item.label}>
            {item.href ? (
              <Link href={item.href} className={rowClass(item.href, false)}>
                <ItemIcon size={16} />
                {item.label}
              </Link>
            ) : (
              <div className="flex items-center gap-3 px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-brand-faint">
                <ItemIcon size={14} />
                {item.label}
              </div>
            )}
            {item.children?.map((child) => {
              const ChildIcon = child.icon;
              return (
                <Link
                  key={child.href}
                  href={child.href}
                  className={rowClass(child.href, true)}
                >
                  <ChildIcon size={15} />
                  {child.label}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}
