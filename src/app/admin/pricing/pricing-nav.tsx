import Link from "next/link";

const TABS = [
  { href: "/admin/pricing", label: "Tiers & Negotiated" },
  { href: "/admin/pricing/rules", label: "Quantity Rules" },
  { href: "/admin/pricing/promotions", label: "Promotions" },
  { href: "/admin/pricing/scheduled", label: "Scheduled Changes" },
];

export function PricingNav({ active }: { active: string }) {
  return (
    <nav className="flex gap-2">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          className={`rounded-full px-3 py-1 text-sm ${
            tab.href === active
              ? "bg-slate-900 text-white"
              : "border border-slate-300 text-slate-600 hover:bg-slate-100"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
