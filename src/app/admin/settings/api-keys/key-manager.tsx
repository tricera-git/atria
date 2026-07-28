"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, inputClass } from "@/components/ui";
import { createApiKeyAction, rotateApiKeyAction } from "./actions";

// Client side of API key management: the plaintext key exists only in the
// action result and is shown exactly once.
export function KeyManager({
  scopes,
}: {
  scopes: { key: string; label: string }[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>(["read:catalog"]);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    setError(null);
    const result = await createApiKeyAction({ name, scopes: selected });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRevealed(result.key);
    setName("");
    router.refresh();
  };

  return (
    <div className="space-y-3">
      {revealed ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3">
          <p className="text-sm font-medium text-emerald-800">
            Copy this key now — it will not be shown again.
          </p>
          <code className="mt-1 block break-all rounded bg-white px-2 py-1 text-xs">
            {revealed}
          </code>
          <button
            type="button"
            onClick={() => setRevealed(null)}
            className="mt-2 text-xs text-emerald-700 underline"
          >
            I&apos;ve copied it
          </button>
        </div>
      ) : null}
      {error ? <p className="text-xs text-red-600">{error}</p> : null}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-xs font-medium text-slate-600">
          Key name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Warehouse integration"
            className={`${inputClass} mt-1 w-64`}
          />
        </label>
        <fieldset className="flex flex-wrap gap-3">
          {scopes.map((scope) => (
            <label key={scope.key} className="flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={selected.includes(scope.key)}
                onChange={() =>
                  setSelected((s) =>
                    s.includes(scope.key)
                      ? s.filter((k) => k !== scope.key)
                      : [...s, scope.key],
                  )
                }
              />
              {scope.label}
            </label>
          ))}
        </fieldset>
        <button
          type="button"
          disabled={busy || !name.trim() || selected.length === 0}
          onClick={create}
          className={buttonClass}
        >
          {busy ? "Creating…" : "Create key"}
        </button>
      </div>
    </div>
  );
}

export function RotateButton({ keyId }: { keyId: string }) {
  const router = useRouter();
  const [revealed, setRevealed] = useState<string | null>(null);

  if (revealed) {
    return (
      <span className="inline-flex items-center gap-2">
        <code className="break-all rounded bg-emerald-50 px-1.5 py-0.5 text-[10px]">
          {revealed}
        </code>
        <button
          type="button"
          onClick={() => setRevealed(null)}
          className="text-xs text-emerald-700 underline"
        >
          copied
        </button>
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={async () => {
        const result = await rotateApiKeyAction({ keyId });
        if (result.ok) {
          setRevealed(result.key);
          router.refresh();
        }
      }}
      className="text-xs text-slate-500 underline hover:text-slate-700"
    >
      Rotate
    </button>
  );
}
