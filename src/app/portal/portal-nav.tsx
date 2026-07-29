"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShoppingCartIcon } from "@phosphor-icons/react";

const NAV = [
  { href: "/portal", label: "Home", exact: true },
  { href: "/portal/shop", label: "Shop" },
  { href: "/portal/orders", label: "Orders" },
  { href: "/portal/quotes", label: "Quotes" },
  { href: "/portal/organization", label: "Account" },
];

// Design screen 3: horizontal nav with a blue underline on the active item,
// plus a cart icon with a count badge.
export function PortalNav({ cartCount }: { cartCount: number }) {
  const pathname = usePathname();

  const isActive = (item: (typeof NAV)[number]) =>
    item.exact
      ? pathname === item.href
      : pathname === item.href || pathname.startsWith(`${item.href}/`);

  return (
    <nav className="flex items-center gap-6">
      {NAV.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={`relative py-5 text-[13px] transition-colors ${
            isActive(item)
              ? "font-medium text-brand-blue after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand-blue"
              : "text-brand-muted hover:text-brand-ink"
          }`}
        >
          {item.label}
        </Link>
      ))}
      <Link
        href="/portal/cart"
        aria-label="Cart"
        className={`relative flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
          pathname.startsWith("/portal/cart")
            ? "text-brand-blue"
            : "text-brand-muted hover:bg-gray-50 hover:text-brand-ink"
        }`}
      >
        <ShoppingCartIcon size={18} />
        {cartCount > 0 ? (
          <span className="absolute top-0.5 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-blue px-1 text-[10px] font-semibold text-white">
            {cartCount}
          </span>
        ) : null}
      </Link>
    </nav>
  );
}
