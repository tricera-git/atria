"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { saveLayoutAction, toggleFieldAction } from "./actions";

// Visual form builder for the Customer Onboarding Form: drag cards to
// reorder (up/down and side-by-side), drag a card's right edge to resize it
// on a 12-column grid. The canvas mirrors exactly what applicants see on
// /apply. Layout autosaves after each change.

export interface BuilderField {
  key: string;
  label: string;
  type: string;
  required: boolean;
  condition: string | null;
  helpText: string | null;
  span: number;
  isActive: boolean;
}

const SPAN_STOPS = [3, 4, 6, 8, 9, 12];
const SPAN_LABELS: Record<number, string> = {
  3: "¼ width",
  4: "⅓ width",
  6: "½ width",
  8: "⅔ width",
  9: "¾ width",
  12: "Full width",
};

function snapSpan(raw: number): number {
  let best = SPAN_STOPS[0];
  for (const stop of SPAN_STOPS) {
    if (Math.abs(stop - raw) < Math.abs(best - raw)) best = stop;
  }
  return best;
}

export function FormBuilder({ fields }: { fields: BuilderField[] }) {
  const [items, setItems] = useState(fields);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  // Read during dragover via ref — state alone is a stale closure during
  // fast drags (dragover can fire before the dragstart re-render).
  const draggingKeyRef = useRef<string | null>(null);
  const [resizingKey, setResizingKey] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const canvasRef = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const schedulePersist = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSaveState("saving");
      const result = await saveLayoutAction(
        itemsRef.current.map((item, index) => ({
          key: item.key,
          sortOrder: (index + 1) * 10,
          span: item.span,
        })),
      );
      setSaveState(result.ok ? "saved" : "error");
    }, 500);
  }, []);

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  // ── Drag to reorder ────────────────────────────────────────────────────────
  const handleDragOver = (
    event: React.DragEvent<HTMLDivElement>,
    targetKey: string,
  ) => {
    event.preventDefault();
    const activeKey = draggingKeyRef.current;
    if (!activeKey || activeKey === targetKey) return;
    const rect = event.currentTarget.getBoundingClientRect();
    // Left half → insert before; right half → after. Rows resolve up/down
    // because the pointer is over a different card entirely.
    const before = event.clientX < rect.left + rect.width / 2;
    setItems((current) => {
      const withoutDragged = current.filter((item) => item.key !== activeKey);
      const dragged = current.find((item) => item.key === activeKey);
      if (!dragged) return current;
      const targetIndex = withoutDragged.findIndex(
        (item) => item.key === targetKey,
      );
      if (targetIndex === -1) return current;
      const insertAt = before ? targetIndex : targetIndex + 1;
      const next = [
        ...withoutDragged.slice(0, insertAt),
        dragged,
        ...withoutDragged.slice(insertAt),
      ];
      if (next.map((i) => i.key).join() === current.map((i) => i.key).join()) {
        return current;
      }
      return next;
    });
  };

  // ── Drag right edge to resize ──────────────────────────────────────────────
  const startResize = (
    event: React.PointerEvent<HTMLDivElement>,
    key: string,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const card = (event.target as HTMLElement).closest(
      "[data-builder-card]",
    ) as HTMLElement | null;
    const canvas = canvasRef.current;
    if (!card || !canvas) return;
    const cardLeft = card.getBoundingClientRect().left;
    const columnWidth = canvas.getBoundingClientRect().width / 12;
    // Synchronously flip cards to draggable=false so the native HTML5 drag
    // can't hijack the resize gesture.
    flushSync(() => setResizingKey(key));

    const onMove = (move: PointerEvent) => {
      const raw = (move.clientX - cardLeft) / columnWidth;
      const span = snapSpan(Math.min(12, Math.max(3, raw)));
      setItems((current) =>
        current.map((item) =>
          item.key === key && item.span !== span ? { ...item, span } : item,
        ),
      );
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setResizingKey(null);
      schedulePersist();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const savedChip = useMemo(() => {
    switch (saveState) {
      case "saving":
        return <span className="text-xs text-slate-500">Saving…</span>;
      case "saved":
        return <span className="text-xs text-emerald-600">Layout saved ✓</span>;
      case "error":
        return (
          <span className="text-xs text-red-600">
            Save failed — try again or reload.
          </span>
        );
      default:
        return null;
    }
  }, [saveState]);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs text-slate-500">
          Drag a field to move it up, down, or beside another field · drag its
          right edge to resize · this canvas matches what applicants see.
        </p>
        {savedChip}
      </div>
      <div
        ref={canvasRef}
        className="grid grid-cols-12 gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3"
      >
        {items.map((item) => (
          <div
            key={item.key}
            data-builder-card
            draggable={resizingKey === null}
            onDragStart={(event) => {
              draggingKeyRef.current = item.key;
              setDraggingKey(item.key);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", item.key);
            }}
            onDragEnd={() => {
              draggingKeyRef.current = null;
              setDraggingKey(null);
              schedulePersist();
            }}
            onDragOver={(event) => handleDragOver(event, item.key)}
            onDrop={(event) => event.preventDefault()}
            style={{ gridColumn: `span ${item.span} / span ${item.span}` }}
            className={`group relative cursor-grab rounded-md border bg-white p-3 shadow-sm transition-shadow ${
              draggingKey === item.key
                ? "border-slate-500 opacity-60 shadow-md"
                : "border-slate-200"
            } ${item.isActive ? "" : "opacity-50"}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-medium text-slate-800">
                  <span aria-hidden className="text-slate-400">
                    ⠿
                  </span>
                  <span className="truncate">
                    {item.label}
                    {item.required ? (
                      <span className="text-red-500"> *</span>
                    ) : null}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-xs text-slate-500">
                  <code>{item.key}</code> · {item.type.toLowerCase()}
                  {!item.isActive ? " · disabled" : ""}
                </div>
                {item.condition ? (
                  <div className="mt-0.5 truncate text-xs text-amber-700">
                    shows when {item.condition}
                  </div>
                ) : null}
              </div>
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
                {SPAN_LABELS[item.span] ?? `${item.span}/12`}
              </span>
            </div>
            {/* Mock input so the canvas reads like the real form */}
            <div className="mt-2 h-8 rounded-md border border-slate-200 bg-slate-50" />
            <div className="mt-2 flex items-center gap-3 text-xs">
              <Link
                href={`/admin/settings/onboarding?edit=${encodeURIComponent(item.key)}#field-properties`}
                className="text-slate-500 underline hover:text-slate-700"
              >
                Edit
              </Link>
              <form action={toggleFieldAction}>
                <input type="hidden" name="key" value={item.key} />
                <input
                  type="hidden"
                  name="isActive"
                  value={item.isActive ? "false" : "true"}
                />
                <button className="text-slate-500 underline hover:text-slate-700">
                  {item.isActive ? "Disable" : "Enable"}
                </button>
              </form>
            </div>
            <div
              role="separator"
              aria-label={`Resize ${item.label}`}
              onPointerDown={(event) => startResize(event, item.key)}
              className={`absolute inset-y-1 right-0 w-2 cursor-ew-resize rounded-r-md ${
                resizingKey === item.key
                  ? "bg-slate-400"
                  : "bg-transparent group-hover:bg-slate-200"
              }`}
            />
          </div>
        ))}
        {items.length === 0 ? (
          <p className="col-span-12 py-6 text-center text-sm text-slate-500">
            No fields yet — add one below.
          </p>
        ) : null}
      </div>
    </div>
  );
}
