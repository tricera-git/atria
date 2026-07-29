"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  SquaresFourIcon,
  ShoppingCartIcon,
  UsersIcon,
  ChartLineUpIcon,
  CoinsIcon,
  type Icon,
} from "@phosphor-icons/react";

// Sales portal nav (design screen 8): a deliberately small surface for reps.
const NAV: { href: string; label: string; icon: Icon; exact?: boolean }[] = [
  { href: "/sales", label: "Dashboard", icon: SquaresFourIcon, exact: true },
  { href: "/sales/order", label: "Order on Behalf", icon: ShoppingCartIcon },
  { href: "/sales/customers", label: "My Customers", icon: UsersIcon },
  { href: "/sales/performance", label: "Performance", icon: ChartLineUpIcon },
  { href: "/sales/commissions", label: "My Commissions", icon: CoinsIcon },
];

export function SalesNav() {
  const pathname = usePathname();
  return (
    <nav className="flex-1 space-y-0.5 px-3 py-4">
      {NAV.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const ItemIcon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex items-center gap-3 rounded-md px-3 py-2 text-[13px] transition-colors ${
              active
                ? "bg-brand-bg/60 font-medium text-brand-blue"
                : "text-brand-muted hover:bg-gray-50 hover:text-brand-ink"
            }`}
          >
            <ItemIcon size={16} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function salesTrailFor(pathname: string): string {
  const match = NAV.filter(
    (item) =>
      pathname === item.href ||
      (!item.exact && pathname.startsWith(`${item.href}/`)),
  ).sort((a, b) => b.href.length - a.href.length)[0];
  return match?.label ?? "Dashboard";
}
