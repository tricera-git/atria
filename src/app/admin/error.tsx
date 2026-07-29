"use client";

import Link from "next/link";

// Renders ForbiddenError and friends as a card instead of a raw overlay.
export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="max-w-md rounded-xl border border-brand-line bg-white p-6 text-center">
        <p className="text-[14px] font-semibold">Something went wrong</p>
        <p className="mt-2 text-[13px] text-brand-muted">
          {error.message || "This page could not be loaded."}
        </p>
        <div className="mt-4 flex justify-center gap-3 text-[13px]">
          <button
            onClick={reset}
            className="rounded-md border border-brand-line px-3 py-1.5 font-medium hover:bg-gray-50"
          >
            Try again
          </button>
          <Link
            href="/admin"
            className="rounded-md bg-brand-ink px-3 py-1.5 font-medium text-white hover:bg-black"
          >
            Back to dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
