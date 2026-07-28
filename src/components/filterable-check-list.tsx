"use client";

import { useState } from "react";
import { inputClass } from "@/components/ui";

// Checkbox list with a search filter for large catalogs. Non-matching rows
// are hidden (not unmounted) so checked selections survive filtering.
export function FilterableCheckList({
  name,
  legend,
  options,
}: {
  name: string;
  legend: string;
  options: { value: string; label: string }[];
}) {
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();

  return (
    <fieldset>
      <legend className="text-xs font-semibold uppercase text-slate-500">
        {legend}
      </legend>
      <input
        type="search"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={`Search ${options.length} option(s)…`}
        className={`${inputClass} mt-1`}
        aria-label={`Search ${legend}`}
      />
      <div className="mt-1 max-h-40 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-2">
        {options.map((option) => {
          const visible =
            !needle || option.label.toLowerCase().includes(needle);
          return (
            <label
              key={option.value}
              className={`flex items-center gap-2 text-sm ${visible ? "" : "hidden"}`}
            >
              <input type="checkbox" name={name} value={option.value} />
              {option.label}
            </label>
          );
        })}
        {options.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing available.</p>
        ) : null}
      </div>
    </fieldset>
  );
}
