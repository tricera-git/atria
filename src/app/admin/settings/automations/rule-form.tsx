"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, inputClass, secondaryButtonClass } from "@/components/ui";
import {
  ACTION_TYPES,
  CONDITION_FIELDS,
  OPERATORS,
  TRIGGERS,
  type RuleAction,
  type RuleCondition,
} from "@/lib/automation-registry";
import { saveRuleAction } from "./actions";

const selectClass =
  "mt-1 block w-full rounded-md border border-slate-300 px-2 py-2 text-sm";

// Visual rule builder: TRIGGER → CONDITIONS (AND) → ACTIONS.
export function RuleForm({
  initial,
  mutatingEnabled,
}: {
  initial?: {
    id: string;
    name: string;
    trigger: string;
    conditions: RuleCondition[];
    actions: RuleAction[];
    fireOnce: boolean;
    cooldownMinutes: number | null;
  };
  mutatingEnabled: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(Boolean(initial));
  const [name, setName] = useState(initial?.name ?? "");
  const [trigger, setTrigger] = useState(initial?.trigger ?? "order.paid");
  const [conditions, setConditions] = useState<RuleCondition[]>(
    initial?.conditions ?? [],
  );
  const [actions, setActions] = useState<RuleAction[]>(
    initial?.actions ?? [{ type: "email_staff", config: "" }],
  );
  const [fireOnce, setFireOnce] = useState(initial?.fireOnce ?? true);
  const [cooldown, setCooldown] = useState(
    initial?.cooldownMinutes ? String(initial.cooldownMinutes) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={buttonClass}>
        New automation rule
      </button>
    );
  }

  const submit = async () => {
    setSaving(true);
    setError(null);
    const result = await saveRuleAction({
      id: initial?.id,
      name,
      trigger,
      conditions: conditions.filter((c) => c.value.trim() !== ""),
      actions: actions.filter((a) => a.type),
      fireOnce,
      cooldownMinutes: cooldown ? Number(cooldown) : null,
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setOpen(false);
    setName("");
    setConditions([]);
    setActions([{ type: "email_staff", config: "" }]);
    router.refresh();
  };

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
      <div className="text-sm font-semibold text-slate-800">
        {initial ? `Edit rule` : "New automation rule"}
      </div>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-medium text-slate-600">
          Rule name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. VIP milestone — $100k lifetime"
            className={`${inputClass} mt-1`}
          />
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Trigger (when this happens…)
          <select
            value={trigger}
            onChange={(e) => setTrigger(e.target.value)}
            className={selectClass}
          >
            {TRIGGERS.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className="rounded-md border border-slate-200 p-3">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Conditions — all must match
        </legend>
        <div className="space-y-2">
          {conditions.map((condition, index) => (
            <div key={index} className="flex items-center gap-2">
              <select
                value={condition.field}
                onChange={(e) =>
                  setConditions((c) =>
                    c.map((entry, i) =>
                      i === index ? { ...entry, field: e.target.value } : entry,
                    ),
                  )
                }
                className={`${selectClass} mt-0 flex-1`}
              >
                {CONDITION_FIELDS.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </select>
              <select
                value={condition.op}
                onChange={(e) =>
                  setConditions((c) =>
                    c.map((entry, i) =>
                      i === index
                        ? { ...entry, op: e.target.value as RuleCondition["op"] }
                        : entry,
                    ),
                  )
                }
                className={`${selectClass} mt-0 w-28`}
              >
                {OPERATORS.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
              <input
                value={condition.value}
                onChange={(e) =>
                  setConditions((c) =>
                    c.map((entry, i) =>
                      i === index ? { ...entry, value: e.target.value } : entry,
                    ),
                  )
                }
                placeholder="value"
                className={`${inputClass} flex-1`}
              />
              <button
                type="button"
                aria-label="Remove condition"
                onClick={() =>
                  setConditions((c) => c.filter((_, i) => i !== index))
                }
                className="rounded-md px-2 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                ✕
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setConditions((c) => [
                ...c,
                { field: "lifetime_sales", op: ">=", value: "" },
              ])
            }
            className="text-xs text-slate-600 underline"
          >
            + Add condition
          </button>
          {conditions.length === 0 ? (
            <p className="text-xs text-slate-500">
              No conditions — the rule fires on every matching event.
            </p>
          ) : null}
        </div>
      </fieldset>

      <fieldset className="rounded-md border border-slate-200 p-3">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Actions — then do this
        </legend>
        <div className="space-y-2">
          {actions.map((action, index) => {
            const spec = ACTION_TYPES.find((a) => a.key === action.type);
            return (
              <div key={index} className="flex items-center gap-2">
                <select
                  value={action.type}
                  onChange={(e) =>
                    setActions((a) =>
                      a.map((entry, i) =>
                        i === index ? { ...entry, type: e.target.value } : entry,
                      ),
                    )
                  }
                  className={`${selectClass} mt-0 flex-1`}
                >
                  {ACTION_TYPES.map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.label}
                    </option>
                  ))}
                </select>
                {spec?.configLabel ? (
                  <input
                    value={action.config ?? ""}
                    onChange={(e) =>
                      setActions((a) =>
                        a.map((entry, i) =>
                          i === index
                            ? { ...entry, config: e.target.value }
                            : entry,
                        ),
                      )
                    }
                    placeholder={spec.configLabel}
                    className={`${inputClass} flex-1`}
                  />
                ) : null}
                <button
                  type="button"
                  aria-label="Remove action"
                  onClick={() => setActions((a) => a.filter((_, i) => i !== index))}
                  className="rounded-md px-2 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  ✕
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() =>
              setActions((a) => [...a, { type: "email_staff", config: "" }])
            }
            className="text-xs text-slate-600 underline"
          >
            + Add action
          </button>
          {actions.some(
            (action) => ACTION_TYPES.find((a) => a.key === action.type)?.mutating,
          ) && !mutatingEnabled ? (
            <p className="text-xs text-amber-700">
              This rule uses a mutating action, but mutating automations are
              disabled for this tenant — the action will be skipped until you
              enable them below.
            </p>
          ) : null}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={fireOnce}
            onChange={(e) => setFireOnce(e.target.checked)}
          />
          Fire once per customer (once-on-crossing)
        </label>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
          Cooldown minutes (optional re-fire)
          <input
            type="number"
            value={cooldown}
            onChange={(e) => setCooldown(e.target.value)}
            className={`${inputClass} w-24`}
          />
        </label>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          disabled={saving || !name.trim()}
          onClick={submit}
          className={buttonClass}
        >
          {saving ? "Saving…" : "Save rule"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className={secondaryButtonClass}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
