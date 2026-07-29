"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, inputClass, secondaryButtonClass } from "@/components/ui";
import { createPoAction } from "./actions";

interface SkuOption {
  id: string;
  label: string;
}

interface Line {
  skuId: string;
  quantity: string;
  unitCost: string;
}

const selectClass =
  "block w-full rounded-md border border-brand-line px-2 py-2 text-[13px]";

export function PoForm({
  vendors,
  skus,
}: {
  vendors: { id: string; name: string }[];
  skus: SkuOption[];
}) {
  const router = useRouter();
  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? "");
  const [expectedAt, setExpectedAt] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([
    { skuId: skus[0]?.id ?? "", quantity: "1", unitCost: "" },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    setError(null);
    const result = await createPoAction({
      vendorId,
      expectedAt,
      notes,
      items: lines
        .filter((line) => line.skuId && Number(line.quantity) > 0)
        .map((line) => ({
          skuId: line.skuId,
          quantity: Number(line.quantity),
          unitCost: line.unitCost || "0",
        })),
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(`/admin/purchasing/${result.id}`);
  };

  const setLine = (index: number, patch: Partial<Line>) =>
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    );

  return (
    <div className="space-y-4">
      {error ? <p className="text-[12px] text-red-600">{error}</p> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
          Vendor
          <select
            value={vendorId}
            onChange={(e) => setVendorId(e.target.value)}
            className={`${selectClass} mt-1`}
          >
            {vendors.map((vendor) => (
              <option key={vendor.id} value={vendor.id}>
                {vendor.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
          Expected date (optional)
          <input
            type="date"
            value={expectedAt}
            onChange={(e) => setExpectedAt(e.target.value)}
            className={`${inputClass} mt-1`}
          />
        </label>
        <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
          Notes (optional)
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={`${inputClass} mt-1`}
          />
        </label>
      </div>

      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
          Line items
        </p>
        {lines.map((line, index) => (
          <div key={index} className="flex items-center gap-2">
            <select
              value={line.skuId}
              onChange={(e) => setLine(index, { skuId: e.target.value })}
              className={`${selectClass} flex-1`}
            >
              {skus.map((sku) => (
                <option key={sku.id} value={sku.id}>
                  {sku.label}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              value={line.quantity}
              onChange={(e) => setLine(index, { quantity: e.target.value })}
              placeholder="Qty"
              className={`${inputClass} w-20 text-center`}
            />
            <input
              type="number"
              step="0.01"
              min="0"
              value={line.unitCost}
              onChange={(e) => setLine(index, { unitCost: e.target.value })}
              placeholder="Unit cost $"
              className={`${inputClass} w-28`}
            />
            <button
              type="button"
              aria-label="Remove line"
              onClick={() =>
                setLines((current) => current.filter((_, i) => i !== index))
              }
              className="rounded-md px-2 py-1 text-brand-faint hover:bg-gray-50 hover:text-brand-red"
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            setLines((current) => [
              ...current,
              { skuId: skus[0]?.id ?? "", quantity: "1", unitCost: "" },
            ])
          }
          className="text-[12px] text-brand-blue underline"
        >
          + Add line
        </button>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          disabled={saving || !vendorId || lines.length === 0}
          onClick={submit}
          className={buttonClass}
        >
          {saving ? "Creating…" : "Create purchase order"}
        </button>
        <button
          type="button"
          onClick={() => router.push("/admin/purchasing")}
          className={secondaryButtonClass}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
