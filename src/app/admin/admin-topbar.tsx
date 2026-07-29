"use client";

import { usePathname } from "next/navigation";
import { BellIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { navTrailFor } from "./admin-nav";

// 64px sticky topbar: uppercase breadcrumb on the left, search + bell on the
// right (search is a visual affordance for now — ⌘K command palette later).
export function AdminTopbar() {
  const pathname = usePathname();
  const trail = ["Home", ...navTrailFor(pathname)];

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-brand-line bg-white px-6 lg:px-8">
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.14em] text-brand-faint">
        {trail.map((segment, index) => (
          <span key={index} className="flex items-center gap-2">
            {index > 0 ? <span>/</span> : null}
            <span
              className={
                index === trail.length - 1 ? "font-medium text-brand-muted" : ""
              }
            >
              {segment}
            </span>
          </span>
        ))}
      </div>
      <div className="flex items-center gap-4">
        <div className="hidden w-64 items-center gap-2 rounded-md border border-brand-line bg-brand-bg px-3 py-1.5 md:flex">
          <MagnifyingGlassIcon size={14} className="text-brand-muted" />
          <input
            type="text"
            placeholder="Search…"
            className="w-full bg-transparent text-[13px] outline-none placeholder:text-brand-faint"
          />
        </div>
        <button
          type="button"
          aria-label="Notifications"
          className="relative flex h-9 w-9 items-center justify-center rounded-md text-brand-muted hover:bg-gray-50"
        >
          <BellIcon size={18} />
        </button>
      </div>
    </header>
  );
}
