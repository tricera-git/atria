"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { inputClass, buttonClass, secondaryButtonClass } from "@/components/ui";
import {
  createFieldInlineAction,
  saveLayoutAction,
  toggleFieldAction,
  updateFieldInlineAction,
} from "./actions";

// Visual form builder for the Customer Onboarding Form: drag field types from
// the palette onto the canvas, drag cards to reorder (up/down and
// side-by-side), drag a card's right edge to resize it on a 12-column grid.
// Editing a field's properties happens in a modal. The canvas mirrors exactly
// what applicants see on /apply. Layout autosaves.

export interface BuilderField {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options: string[];
  visibleIfField: string | null;
  visibleIfValues: string[];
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

function typeNeedsOptions(type: string): boolean {
  return PALETTE.find((entry) => entry.type === type)?.needsOptions ?? false;
}

function typeLabel(type: string): string {
  return PALETTE.find((entry) => entry.type === type)?.label ?? type;
}

// Checkbox-style fields submit "true" when checked, so a condition on them is
// simply "is checked".
function isCheckboxType(type: string): boolean {
  return type === "CHECKBOX" || type === "ACKNOWLEDGEMENT";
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

function makeDraft(type: string): CanvasItem {
  return {
    key: DRAFT_KEY,
    label: "",
    type,
    required: false,
    options: [],
    visibleIfField: null,
    visibleIfValues: [],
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
  const [editingKey, setEditingKey] = useState<string | null>(null);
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
  const editingItem = editingKey
    ? (items.find((item) => item.key === editingKey) ?? null)
    : null;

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
    const options = form.options
      .split("\n")
      .map((option) => option.trim())
      .filter(Boolean);
    const result = await createFieldInlineAction({
      label: form.label,
      type: draft.type,
      required: form.required,
      options,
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
              options,
            }
          : item,
      ),
    );
    schedulePersist();
  };

  // ── Edit modal ─────────────────────────────────────────────────────────────
  const saveEdit = async (form: {
    label: string;
    type: string;
    required: boolean;
    options: string[];
    helpText: string;
    visibleIfField: string | null;
    visibleIfValues: string[];
  }): Promise<string | null> => {
    const item = itemsRef.current.find((entry) => entry.key === editingKey);
    if (!item) return "Field not found.";
    const index = itemsRef.current
      .filter((entry) => !entry.isDraft)
      .findIndex((entry) => entry.key === item.key);
    const result = await updateFieldInlineAction({
      key: item.key,
      ...form,
      sortOrder: (index + 1) * 10,
    });
    if (!result.ok) return result.error;
    setItems((current) =>
      current.map((entry) =>
        entry.key === item.key ? { ...entry, ...form } : entry,
      ),
    );
    setEditingKey(null);
    return null;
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

  const labelForKey = (key: string) =>
    items.find((item) => item.key === key)?.label ?? key;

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
              needsOptions={typeNeedsOptions(item.type)}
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
                    {typeLabel(item.type)}
                    {!item.isActive ? " · disabled" : ""}
                  </div>
                  {item.visibleIfField ? (
                    <div className="mt-0.5 truncate text-xs text-amber-700">
                      shows when {labelForKey(item.visibleIfField)}
                      {isCheckboxType(
                        items.find((f) => f.key === item.visibleIfField)?.type ??
                          "",
                      )
                        ? " is checked"
                        : ` = ${item.visibleIfValues.join(" | ")}`}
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
                <button
                  type="button"
                  onClick={() => setEditingKey(item.key)}
                  className="text-slate-500 underline hover:text-slate-700"
                >
                  Edit
                </button>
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

      {editingItem ? (
        <EditFieldModal
          key={editingItem.key}
          item={editingItem}
          otherFields={items.filter(
            (item) => !item.isDraft && item.key !== editingItem.key,
          )}
          onSave={saveEdit}
          onClose={() => setEditingKey(null)}
        />
      ) : null}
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

  return (
    <div
      data-builder-card
      onDragOver={onDragOverCard}
      onDrop={(event) => event.preventDefault()}
      style={{ gridColumn: `span ${item.span} / span ${item.span}` }}
      className="rounded-md border-2 border-dashed border-slate-400 bg-white p-3 shadow-sm"
    >
      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
        New {typeLabel(item.type)} field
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

// Modal editor for an existing field's properties. The visibility condition is
// chosen from a dropdown of the other fields by their friendly labels; when
// the chosen field has predefined options those are offered as checkboxes.
function EditFieldModal({
  item,
  otherFields,
  onSave,
  onClose,
}: {
  item: CanvasItem;
  otherFields: CanvasItem[];
  onSave: (form: {
    label: string;
    type: string;
    required: boolean;
    options: string[];
    helpText: string;
    visibleIfField: string | null;
    visibleIfValues: string[];
  }) => Promise<string | null>;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(item.label);
  const [type, setType] = useState(item.type);
  const [required, setRequired] = useState(item.required);
  const [optionsText, setOptionsText] = useState(item.options.join("\n"));
  const [helpText, setHelpText] = useState(item.helpText ?? "");
  const [conditionField, setConditionField] = useState(
    item.visibleIfField ?? "",
  );
  const [conditionValues, setConditionValues] = useState<string[]>(
    item.visibleIfValues,
  );
  const [conditionText, setConditionText] = useState(
    item.visibleIfValues.join(", "),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const controllingField =
    otherFields.find((field) => field.key === conditionField) ?? null;
  const controlHasOptions = (controllingField?.options.length ?? 0) > 0;
  const controlIsCheckbox = controllingField
    ? isCheckboxType(controllingField.type)
    : false;

  const pickConditionField = (key: string) => {
    setConditionField(key);
    const next = otherFields.find((field) => field.key === key) ?? null;
    // Checkbox-style fields submit "true"; anything else starts empty.
    setConditionValues(next && isCheckboxType(next.type) ? ["true"] : []);
    setConditionText("");
  };

  const toggleConditionValue = (value: string) => {
    setConditionValues((current) =>
      current.includes(value)
        ? current.filter((entry) => entry !== value)
        : [...current, value],
    );
  };

  const submit = async () => {
    const values = controlHasOptions
      ? conditionValues
      : controlIsCheckbox
        ? ["true"]
        : conditionText
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean);
    if (conditionField && values.length === 0) {
      setError(
        "Pick at least one answer for the visibility condition, or set it back to “Always show”.",
      );
      return;
    }
    setSaving(true);
    setError(null);
    const failure = await onSave({
      label,
      type,
      required,
      options: typeNeedsOptions(type)
        ? optionsText.split("\n").map((option) => option.trim()).filter(Boolean)
        : [],
      helpText,
      visibleIfField: conditionField || null,
      visibleIfValues: conditionField ? values : [],
    });
    setSaving(false);
    if (failure) setError(failure);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Edit field ${item.label}`}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-5 shadow-xl"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-800">
              Edit field
            </h2>
            <p className="text-xs text-slate-500">
              Saved as <code>{item.key}</code>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md px-2 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            ✕
          </button>
        </div>

        {error ? <p className="mb-3 text-xs text-red-600">{error}</p> : null}

        <div className="space-y-3">
          <label className="block text-xs font-medium text-slate-600">
            Label shown to applicants
            <input
              autoFocus
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              className={`${inputClass} mt-1`}
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-600">
              Field type
              <select
                value={type}
                onChange={(event) => setType(event.target.value)}
                className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-2 text-sm"
              >
                {PALETTE.map((entry) => (
                  <option key={entry.type} value={entry.type}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-5 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={required}
                onChange={(event) => setRequired(event.target.checked)}
              />
              Required
            </label>
          </div>

          {typeNeedsOptions(type) ? (
            <label className="block text-xs font-medium text-slate-600">
              Options — one per line
              <textarea
                rows={4}
                value={optionsText}
                onChange={(event) => setOptionsText(event.target.value)}
                className={`${inputClass} mt-1`}
              />
            </label>
          ) : null}

          <label className="block text-xs font-medium text-slate-600">
            Help text shown under the field (optional)
            <input
              value={helpText}
              onChange={(event) => setHelpText(event.target.value)}
              className={`${inputClass} mt-1`}
            />
          </label>

          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Visibility
            </legend>
            <label className="block text-xs font-medium text-slate-600">
              Show this field
              <select
                value={conditionField}
                onChange={(event) => pickConditionField(event.target.value)}
                className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-2 text-sm"
              >
                <option value="">Always</option>
                {otherFields.map((field) => (
                  <option key={field.key} value={field.key}>
                    Only when “{field.label}” matches…
                  </option>
                ))}
              </select>
            </label>

            {controllingField ? (
              controlHasOptions ? (
                <div className="mt-2">
                  <p className="text-xs font-medium text-slate-600">
                    …the answer to “{controllingField.label}” is any of:
                  </p>
                  <div className="mt-1 space-y-1">
                    {controllingField.options.map((option) => (
                      <label
                        key={option}
                        className="flex items-center gap-2 text-sm font-normal"
                      >
                        <input
                          type="checkbox"
                          checked={conditionValues.includes(option)}
                          onChange={() => toggleConditionValue(option)}
                        />
                        {option}
                      </label>
                    ))}
                  </div>
                </div>
              ) : controlIsCheckbox ? (
                <p className="mt-2 text-xs text-slate-600">
                  This field will show when “{controllingField.label}” is
                  checked.
                </p>
              ) : (
                <label className="mt-2 block text-xs font-medium text-slate-600">
                  …the answer to “{controllingField.label}” is any of
                  (comma-separated)
                  <input
                    value={conditionText}
                    onChange={(event) => setConditionText(event.target.value)}
                    placeholder="e.g. Yes, Sometimes"
                    className={`${inputClass} mt-1`}
                  />
                </label>
              )
            ) : null}
          </fieldset>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || !label.trim()}
            onClick={submit}
            className={buttonClass}
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
