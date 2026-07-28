"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, inputClass } from "@/components/ui";
import { createEndpointAction, testEndpointAction } from "./actions";

export function EndpointCreator({ eventTypes }: { eventTypes: string[] }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["*"]);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    setError(null);
    const result = await createEndpointAction({ url, events });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSecret(result.secret);
    setUrl("");
    router.refresh();
  };

  const toggleEvent = (event: string) => {
    setEvents((current) => {
      if (event === "*") return ["*"];
      const withoutAll = current.filter((entry) => entry !== "*");
      return withoutAll.includes(event)
        ? withoutAll.filter((entry) => entry !== event)
        : [...withoutAll, event];
    });
  };

  return (
    <div className="space-y-3">
      {secret ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3">
          <p className="text-sm font-medium text-emerald-800">
            Signing secret — copy it now; deliveries are signed with it
            (X-Gatehouse-Signature: sha256=HMAC(secret, timestamp.body)).
          </p>
          <code className="mt-1 block break-all rounded bg-white px-2 py-1 text-xs">
            {secret}
          </code>
          <button
            type="button"
            onClick={() => setSecret(null)}
            className="mt-2 text-xs text-emerald-700 underline"
          >
            I&apos;ve copied it
          </button>
        </div>
      ) : null}
      {error ? <p className="text-xs text-red-600">{error}</p> : null}

      <label className="block text-xs font-medium text-slate-600">
        Destination URL
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com/webhooks/gatehouse"
          className={`${inputClass} mt-1`}
        />
      </label>
      <fieldset>
        <legend className="text-xs font-medium text-slate-600">Events</legend>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          <label className="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={events.includes("*")}
              onChange={() => toggleEvent("*")}
            />
            All events
          </label>
          {eventTypes.map((event) => (
            <label key={event} className="flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={events.includes("*") || events.includes(event)}
                disabled={events.includes("*")}
                onChange={() => toggleEvent(event)}
              />
              {event}
            </label>
          ))}
        </div>
      </fieldset>
      <button
        type="button"
        disabled={busy || !url.trim() || events.length === 0}
        onClick={create}
        className={buttonClass}
      >
        {busy ? "Creating…" : "Add endpoint"}
      </button>
    </div>
  );
}

export function TestButton({ endpointId }: { endpointId: string }) {
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const outcome = await testEndpointAction({ endpointId });
          setBusy(false);
          setResult(
            outcome.ok ? `✓ HTTP ${outcome.responseCode}` : `✗ ${outcome.error}`,
          );
        }}
        className="text-xs text-slate-500 underline hover:text-slate-700"
      >
        {busy ? "Testing…" : "Test"}
      </button>
      {result ? (
        <span
          className={`max-w-56 truncate text-[11px] ${
            result.startsWith("✓") ? "text-emerald-600" : "text-red-600"
          }`}
          title={result}
        >
          {result}
        </span>
      ) : null}
    </span>
  );
}
