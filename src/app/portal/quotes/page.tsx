import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import { Card, StatusBadge, tableClass, tdClass, thClass } from "@/components/ui";

// Quotes index (the nav previously linked here without a page). Shows every
// quote prepared for this organization; open ones link to the accept flow.
export default async function QuotesPage() {
  const ctx = await requireCustomer("orders:view");
  const quotes = await prisma.quote.findMany({
    where: { tenantId: ctx.tenant.id, customerOrgId: ctx.organization.id },
    include: {
      createdBy: true,
      items: true,
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Quotes</h1>
        <p className="mt-1 text-[13px] text-brand-muted">
          Preloaded carts prepared for you by your sales rep. Accepting a quote
          loads it into your cart at current prices.
        </p>
      </div>
      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Quote</th>
              <th className={thClass}>Prepared by</th>
              <th className={thClass}>Items</th>
              <th className={thClass}>Created</th>
              <th className={thClass}>Status</th>
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {quotes.map((quote) => (
              <tr key={quote.id}>
                <td className={`${tdClass} font-medium`}>
                  Quote {quote.id.slice(-6).toUpperCase()}
                  {quote.message ? (
                    <p className="max-w-56 truncate text-[11px] font-normal text-brand-faint">
                      {quote.message}
                    </p>
                  ) : null}
                </td>
                <td className={tdClass}>{quote.createdBy.name}</td>
                <td className={`${tdClass} tnum`}>{quote.items.length}</td>
                <td className={`${tdClass} text-brand-muted`}>
                  {quote.createdAt.toISOString().slice(0, 10)}
                </td>
                <td className={tdClass}>
                  <StatusBadge status={quote.status} />
                </td>
                <td className={tdClass}>
                  {quote.status === "OPEN" ? (
                    <Link
                      href={`/portal/quotes/${quote.id}`}
                      className="text-[12px] font-medium text-brand-blue hover:underline"
                    >
                      Review &amp; accept
                    </Link>
                  ) : null}
                </td>
              </tr>
            ))}
            {quotes.length === 0 ? (
              <tr>
                <td colSpan={6} className={`${tdClass} text-brand-muted`}>
                  No quotes yet — your sales rep can prepare one for you.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
