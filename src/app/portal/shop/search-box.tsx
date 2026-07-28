"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { inputClass } from "@/components/ui";

interface SearchHit {
  skuId: string;
  name: string;
  variantLabel: string | null;
  familyName: string | null;
  familySlug: string | null;
  basePrice: string;
  status: string;
  isBundle: boolean;
}

// Debounced typeahead (codex §19): results populate as the user types.
export function SearchBox() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (query.trim().length < 2) return;
    const timer = setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      try {
        const response = await fetch(
          `/api/search?q=${encodeURIComponent(query.trim())}`,
          { signal: controller.signal },
        );
        if (response.ok) {
          const payload = (await response.json()) as { results: SearchHit[] };
          setHits(payload.results);
          setOpen(true);
        }
      } catch {
        // aborted or network hiccup — keep prior results
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <div className="relative max-w-xl">
      <input
        value={query}
        onChange={(e) => {
          const next = e.target.value;
          setQuery(next);
          if (next.trim().length < 2) {
            setHits([]);
            setOpen(false);
          }
        }}
        onFocus={() => hits.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search products — try BPC157, TB-500, thymosin…"
        className={inputClass}
        aria-label="Search products"
      />
      {open ? (
        <div className="absolute z-20 mt-1 w-full rounded-md border border-slate-200 bg-white shadow-lg">
          {hits.length === 0 ? (
            <div className="px-3 py-2 text-sm text-slate-500">
              {loading ? "Searching…" : "No matches."}
            </div>
          ) : (
            <ul>
              {hits.map((hit) => (
                <li key={hit.skuId}>
                  <Link
                    href={
                      hit.familySlug
                        ? `/portal/shop/${hit.familySlug}`
                        : "/portal/shop"
                    }
                    className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm hover:bg-slate-50"
                  >
                    <span>
                      <span className="font-medium">{hit.name}</span>
                      {hit.isBundle ? (
                        <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                          bundle
                        </span>
                      ) : null}
                      {hit.familyName && hit.familyName !== hit.name ? (
                        <span className="ml-2 text-xs text-slate-500">
                          {hit.familyName}
                        </span>
                      ) : null}
                    </span>
                    <span className="whitespace-nowrap text-slate-700">
                      ${Number(hit.basePrice).toFixed(2)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
