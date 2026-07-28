"use client";

import { useState } from "react";
import { buttonClass, inputClass } from "@/components/ui";
import type { ImportResult } from "@/server/catalog-import";
import { importProductsAction } from "./actions";

export function ImportForm() {
  const [result, setResult] = useState<ImportResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (formData: FormData) => {
    setSubmitting(true);
    setResult(await importProductsAction(formData));
    setSubmitting(false);
  };

  return (
    <div className="space-y-4">
      <form action={submit} className="space-y-3">
        <label className="block text-xs font-medium text-slate-600">
          CSV file
          <input
            type="file"
            name="file"
            accept=".csv,text/csv"
            className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:text-slate-700 hover:file:bg-slate-50"
          />
        </label>
        <label className="block text-xs font-medium text-slate-600">
          …or paste CSV rows (including the header line)
          <textarea
            name="pasted"
            rows={6}
            className={`${inputClass} mt-1 font-mono text-xs`}
          />
        </label>
        <button disabled={submitting} className={buttonClass}>
          {submitting ? "Importing…" : "Import products"}
        </button>
      </form>

      {result && !result.ok ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {result.error}
        </p>
      ) : null}

      {result?.ok ? (
        <div className="space-y-2">
          <p className="text-sm">
            <span className="font-medium text-emerald-700">
              {result.created} created
            </span>
            <span className="ml-2 font-medium text-sky-700">
              {result.updated} updated
            </span>
            {result.failed > 0 ? (
              <span className="ml-2 font-medium text-red-600">
                {result.failed} failed
              </span>
            ) : null}
          </p>
          <div className="max-h-96 overflow-y-auto rounded-md border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2">Line</th>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Detail</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.line} className="border-t border-slate-100">
                    <td className="px-3 py-1.5 text-slate-500">{row.line}</td>
                    <td className="px-3 py-1.5 font-medium">{row.skuCode}</td>
                    <td
                      className={`px-3 py-1.5 ${
                        row.ok ? "text-emerald-700" : "text-red-600"
                      }`}
                    >
                      {row.action}
                    </td>
                    <td className="px-3 py-1.5 text-slate-600">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
