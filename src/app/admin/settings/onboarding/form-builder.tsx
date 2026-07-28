"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { inputClass, buttonClass, secondaryButtonClass } from "@/components/ui";
import {
  createFieldInlineAction,
  saveLayoutAction,
  toggleFieldAction,
} from "./actions";

// Visual form builder for the Customer Onboarding Form: drag field types from
// the palette onto the canvas, drag cards to reorder (up/down and
// side-by-side), drag a card's right edge to resize it on a 12-column grid.
// The canvas mirrors exactly what applicants see on /apply. Layout autosaves.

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

interface CanvasItem extends BuilderField {
  isDraft?: boolean;
}

const DRAFT_KEY = "__draft__";

const PALETTE: { type: string; label: string; icon: string; needsOptions?: boolean }[] = [
  { type: "SHORT_TEXT", label: "Short text", icon: "⌨" },
  { type: "LONG_TEXT", label: "Long text", icon: "¶" },
  { type: "EMAIL", label: "Email", icon: "@" },
  { type: "PHONE", label: "Phone", icon: "☎" },
  { type: "NUMBER", label: "Number", icon: "#" },
  { type: "CURRENCY", label: "Currency", icon: "$" },
  { type: "DROPDOWN", label: "Dropdown", icon: "▾", needsOptions: true },
  { type: "MULTI_SELECT", label: "Multi-select", icon: "☰", needsOptions: true },
  { type: "CHECKBOX", label: "Checkbox", icon: "☑" },
  { type: "RADIO", label: "Radio", icon: "◉", needsOptions: true },
  { type: "DATE", label: "Date", icon: "📅" },
  { type: "FILE", label: "File", icon: "📎" },
  { type: "ACKNOWLEDGEMENT", label: "Acknowledgement", icon: "✓" },
];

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

function makeDraft(type: string): CanvasItem {
  return {
    key: DRAFT_KEY,
    label: "",
    type,
    required: false,
    condition: null,
    helpText: null,
    span: 12,
    isActive: true,
    isDraft: true,
  };
}

export function FormBuilder({ fields }: { fields: BuilderField[] }) {
  const [items, setItems] = useState<CanvasItem[]>(fields);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [resizingKey, setResizingKey] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [draftError, setDraftError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Read during dragover via ref — state alone is a stale closure during
  // fast drags (dragover can fire before the dragstart re-render).
  const draggingKeyRef = useRef<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const hasDraft = items.some((item) => item.isDraft);

  const schedulePersist = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSaveState("saving");
      const result = await saveLayoutAction(
        itemsRef.current
          .filter((item) => !item.isDraft)
          .map((item, index) => ({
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

  // ── Drag to reorder (cards and palette drafts share this) ────────────────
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

  // ── Palette ────────────────────────────────────────────────────────────────
  const startPaletteDrag = (
    event: React.DragEvent<HTMLDivElement>,
    type: string,
  ) => {
    if (hasDraft) {
      event.preventDefault();
      return;
    }
    setItems((current) => [...current, makeDraft(type)]);
    draggingKeyRef.current = DRAFT_KEY;
    setDraggingKey(DRAFT_KEY);
    setDraftError(null);
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("text/plain", `new:${type}`);
  };

  const endPaletteDrag = (event: React.DragEvent<HTMLDivElement>) => {
    draggingKeyRef.current = null;
    setDraggingKey(null);
    // Dropped outside the canvas → cancel the draft
    if (event.dataTransfer.dropEffect === "none") {
      setItems((current) => current.filter((item) => !item.isDraft));
    }
  };

  const addDraftAtEnd = (type: string) => {
    if (hasDraft) return;
    setDraftError(null);
    setItems((current) => [...current, makeDraft(type)]);
  };

  const cancelDraft = () => {
    setDraftError(null);
    setItems((current) => current.filter((item) => !item.isDraft));
  };

  const createDraft = async (form: {
    label: string;
    required: boolean;
    options: string;
  }) => {
    const draft = itemsRef.current.find((item) => item.isDraft);
    if (!draft) return;
    setCreating(true);
    setDraftError(null);
    const draftIndex = itemsRef.current.findIndex((item) => item.isDraft);
    const result = await createFieldInlineAction({
      label: form.label,
      type: draft.type,
      required: form.required,
      options: form.options.split("\n"),
      sortOrder: (draftIndex + 1) * 10,
    });
    setCreating(false);
    if (!result.ok) {
      setDraftError(result.error);
      return;
    }
    setItems((current) =>
      current.map((item) =>
        item.isDraft
          ? {
              ...item,
              isDraft: false,
              key: result.key,
              label: form.label.trim(),
              required: form.required,
            }
          : item,
      ),
    );
    schedulePersist();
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
      {/* Field-type palette */}
      <div className="mb-3 rounded-lg border border-slate-200 bg-white p-2">
        <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Field types — drag onto the form (or click to add at the end)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {PALETTE.map((entry) => (
            <div
              key={entry.type}
              draggable={!hasDraft}
              onDragStart={(event) => startPaletteDrag(event, entry.type)}
              onDragEnd={endPaletteDrag}
              onClick={() => addDraftAtEnd(entry.type)}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  addDraftAtEnd(entry.type);
                }
              }}
              className={`flex cursor-grab items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 hover:bg-white ${
                hasDraft ? "cursor-not-allowed opacity-40" : ""
              }`}
            >
              <span aria-hidden>{entry.icon}</span>
              {entry.label}
            </div>
          ))}
        </div>
      </div>

      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs text-slate-500">
          Drag a field to move it up, down, or beside another field · drag its
          right edge to resize · this canvas matches what applicants see.
        </p>
        {savedChip}
      </div>
      <div
        ref={canvasRef}
        onDragOver={(event) => {
          // Allow dropping anywhere on the canvas (incl. empty space)
          if (draggingKeyRef.current) event.preventDefault();
        }}
        onDrop={(event) => event.preventDefault()}
        className="grid grid-cols-12 gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3"
      >
        {items.map((item) =>
          item.isDraft ? (
            <DraftCard
              key={DRAFT_KEY}
              item={item}
              needsOptions={
                PALETTE.find((entry) => entry.type === item.type)
                  ?.needsOptions ?? false
              }
              error={draftError}
              creating={creating}
              onDragOverCard={(event) => handleDragOver(event, item.key)}
              onCreate={createDraft}
              onCancel={cancelDraft}
            />
          ) : (
            <div
              key={item.key}
              data-builder-card
              draggable={resizingKey === null && !hasDraft}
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
          ),
        )}
        {items.length === 0 ? (
          <p className="col-span-12 py-6 text-center text-sm text-slate-500">
            Drag a field type here to start building the form.
          </p>
        ) : null}
      </div>
    </div>
  );
}

// The just-dropped field: name it (and add options where relevant) before it
// becomes a real field.
function DraftCard({
  item,
  needsOptions,
  error,
  creating,
  onDragOverCard,
  onCreate,
  onCancel,
}: {
  item: CanvasItem;
  needsOptions: boolean;
  error: string | null;
  creating: boolean;
  onDragOverCard: (event: React.DragEvent<HTMLDivElement>) => void;
  onCreate: (form: { label: string; required: boolean; options: string }) => void;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState("");
  const [required, setRequired] = useState(false);
  const [options, setOptions] = useState("");
  const typeLabel =
    PALETTE.find((entry) => entry.type === item.type)?.label ?? item.type;

  return (
    <div
      data-builder-card
      onDragOver={onDragOverCard}
      onDrop={(event) => event.preventDefault()}
      style={{ gridColumn: `span ${item.span} / span ${item.span}` }}
      className="rounded-md border-2 border-dashed border-slate-400 bg-white p-3 shadow-sm"
    >
      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
        New {typeLabel} field
      </div>
      {error ? (
        <p className="mb-2 text-xs text-red-600">{error}</p>
      ) : null}
      <div className="space-y-2">
        <label className="block text-xs font-medium text-slate-600">
          Label shown to applicants
          <input
            autoFocus
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && label.trim()) {
                event.preventDefault();
                onCreate({ label, required, options });
              }
              if (event.key === "Escape") onCancel();
            }}
            placeholder="e.g. Years in business"
            className={`${inputClass} mt-1`}
          />
        </label>
        {needsOptions ? (
          <label className="block text-xs font-medium text-slate-600">
            Options — one per line
            <textarea
              rows={3}
              value={options}
              onChange={(event) => setOptions(event.target.value)}
              className={`${inputClass} mt-1`}
            />
          </label>
        ) : null}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={required}
            onChange={(event) => setRequired(event.target.checked)}
          />
          Required
        </label>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={creating || !label.trim()}
            onClick={() => onCreate({ label, required, options })}
            className={buttonClass}
          >
            {creating ? "Creating…" : "Create field"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className={secondaryButtonClass}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
