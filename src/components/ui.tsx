import type { ReactNode } from "react";

// Shared UI primitives in the Atriva design language: white rounded-xl cards
// on a zinc page, 13px body type with tabular numerals, near-black primary
// actions, blue accent, dot/tinted status treatment.

export function Card({
  title,
  children,
  className = "",
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-xl border border-brand-line bg-white p-5 ${className}`}
    >
      {title ? (
        <h2 className="mb-4 text-[14px] font-semibold text-brand-ink">
          {title}
        </h2>
      ) : null}
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  accent?: "blue" | "green" | "amber" | "red";
}) {
  const accentBorder =
    accent === "blue"
      ? "border-l-2 border-l-brand-blue"
      : accent === "green"
        ? "border-l-2 border-l-brand-green"
        : accent === "amber"
          ? "border-l-2 border-l-brand-amber"
          : accent === "red"
            ? "border-l-2 border-l-brand-red"
            : "";
  return (
    <div
      className={`rounded-xl border border-brand-line bg-white p-5 ${accentBorder}`}
    >
      <div className="text-[11px] font-medium uppercase tracking-wider text-brand-muted">
        {label}
      </div>
      <div className="tnum mt-1.5 text-[24px] leading-none font-bold">{value}</div>
      {hint ? (
        <div className="mt-2 text-[11px] text-brand-faint">{hint}</div>
      ) : null}
    </div>
  );
}

const GREEN = ["active", "paid", "delivered", "completed", "success", "fulfilled", "approved", "captured", "ready", "accepted"];
const RED = ["failed", "declined", "suspended", "cancelled", "error", "refunded", "revoked", "expired"];
const BLUE = ["shipped", "received", "sent", "running"];

function statusTone(status: string): string {
  const key = status.toLowerCase().replace(/[\s_-]+/g, " ");
  if (GREEN.some((word) => key.includes(word)))
    return "bg-emerald-50 text-emerald-700";
  if (RED.some((word) => key.includes(word))) return "bg-red-50 text-red-600";
  if (BLUE.some((word) => key.includes(word))) return "bg-blue-50 text-brand-blue";
  return "bg-amber-50 text-amber-700";
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium capitalize ${statusTone(status)}`}
    >
      {status.toLowerCase().replace(/_/g, " ")}
    </span>
  );
}

// Inline "● Completed" treatment used in activity tables.
export function StatusDot({ status }: { status: string }) {
  const key = status.toLowerCase();
  const color = GREEN.some((w) => key.includes(w))
    ? "text-brand-green"
    : RED.some((w) => key.includes(w))
      ? "text-brand-red"
      : BLUE.some((w) => key.includes(w))
        ? "text-brand-blue"
        : "text-brand-amber";
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[12px] font-medium capitalize ${color}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status.toLowerCase().replace(/_/g, " ")}
    </span>
  );
}

export function ErrorNotice({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">
      {message}
    </div>
  );
}

export const inputClass =
  "w-full rounded-md border border-brand-line bg-white px-3 py-2 text-[13px] placeholder:text-brand-faint focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/15";

export const buttonClass =
  "inline-flex items-center justify-center gap-1.5 rounded-md bg-brand-ink px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-black disabled:opacity-50";

export const secondaryButtonClass =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-brand-line bg-white px-3 py-1.5 text-[13px] font-medium text-brand-ink transition-colors hover:bg-gray-50";

export const tableClass = "w-full border-collapse text-left text-[13px]";
export const thClass =
  "border-b border-brand-line bg-brand-bg/60 px-3 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-brand-faint first:rounded-tl-md last:rounded-tr-md";
export const tdClass =
  "border-b border-brand-line px-3 py-3 align-top text-brand-ink";

// Page-level heading with the muted subtitle used across the designs.
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">{title}</h1>
        {subtitle ? (
          <p className="mt-1 text-[13px] text-brand-muted">{subtitle}</p>
        ) : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}
