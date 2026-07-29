// Report registry shared by the report pages and CSV export routes.

export type ColumnKind = "text" | "money" | "num" | "pct";

export interface ReportColumn {
  key: string;
  label: string;
  kind?: ColumnKind;
}

export interface ReportDef {
  key: string;
  title: string;
  subtitle: string;
  columns: ReportColumn[];
  // Reports without a period selector (point-in-time views)
  periodless?: boolean;
}

export const REPORTS: ReportDef[] = [
  {
    key: "sales-overview",
    title: "Sales overview",
    subtitle: "Revenue, orders, and AOV by day with period comparison",
    columns: [
      { key: "date", label: "Date" },
      { key: "revenue", label: "Revenue", kind: "money" },
      { key: "orders", label: "Orders", kind: "num" },
      { key: "aov", label: "AOV", kind: "money" },
    ],
  },
  {
    key: "sales-by-customer",
    title: "Sales by customer",
    subtitle: "Ranked customer spend for the period",
    columns: [
      { key: "customer", label: "Customer" },
      { key: "tier", label: "Tier" },
      { key: "revenue", label: "Revenue", kind: "money" },
      { key: "orders", label: "Orders", kind: "num" },
      { key: "aov", label: "AOV", kind: "money" },
      { key: "lastOrderAt", label: "Last order" },
    ],
  },
  {
    key: "sales-by-product",
    title: "Sales by product",
    subtitle: "Units, revenue, and discount impact by SKU",
    columns: [
      { key: "skuCode", label: "SKU" },
      { key: "name", label: "Product" },
      { key: "family", label: "Family" },
      { key: "units", label: "Units", kind: "num" },
      { key: "revenue", label: "Revenue", kind: "money" },
      { key: "avgUnit", label: "Avg unit", kind: "money" },
      { key: "discountGiven", label: "Discount given", kind: "money" },
    ],
  },
  {
    key: "financial-liability",
    title: "Financial & program liability",
    subtitle: "Store credit, loyalty value, commissions, and refunds",
    columns: [
      { key: "metric", label: "Metric" },
      { key: "value", label: "Value", kind: "money" },
      { key: "detail", label: "Detail" },
    ],
  },
  {
    key: "commissions",
    title: "Commissions",
    subtitle: "Accruals by agent and order for the period",
    columns: [
      { key: "date", label: "Date" },
      { key: "agent", label: "Agent" },
      { key: "orderNumber", label: "Order", kind: "num" },
      { key: "orderTotal", label: "Order total", kind: "money" },
      { key: "ratePct", label: "Rate %", kind: "num" },
      { key: "amount", label: "Commission", kind: "money" },
      { key: "status", label: "Status" },
    ],
  },
  {
    key: "reps-to-plan",
    title: "Sales reps to plan",
    subtitle: "Month-to-date attainment against quota",
    periodless: true,
    columns: [
      { key: "rep", label: "Rep" },
      { key: "accounts", label: "Accounts", kind: "num" },
      { key: "mtdSales", label: "MTD sales", kind: "money" },
      { key: "mtdOrders", label: "MTD orders", kind: "num" },
      { key: "quota", label: "Quota", kind: "money" },
      { key: "attainmentPct", label: "Attainment", kind: "pct" },
      { key: "accruedCommission", label: "Accrued commission", kind: "money" },
    ],
  },
  {
    key: "customer-activation",
    title: "Customer activation",
    subtitle: "Time from approval to first order for new customers",
    columns: [
      { key: "customer", label: "Customer" },
      { key: "created", label: "Created" },
      { key: "approved", label: "Approved" },
      { key: "firstOrder", label: "First order" },
      { key: "daysToFirstOrder", label: "Days to activate", kind: "num" },
      { key: "status", label: "Status" },
    ],
  },
  {
    key: "abandoned-carts",
    title: "Abandoned carts",
    subtitle: "Active carts idle for 24+ hours",
    periodless: true,
    columns: [
      { key: "customer", label: "Customer" },
      { key: "items", label: "Items", kind: "num" },
      { key: "estValue", label: "Est. value", kind: "money" },
      { key: "ageHours", label: "Idle (hours)", kind: "num" },
      { key: "rep", label: "Assigned rep" },
    ],
  },
];

export function reportDef(key: string): ReportDef | undefined {
  return REPORTS.find((report) => report.key === key);
}
