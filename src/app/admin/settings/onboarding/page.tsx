import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { parseCondition, parseOptions } from "@/lib/application-fields";
import {
  Card,
  ErrorNotice,
  buttonClass,
  inputClass,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { saveFieldAction, toggleFieldAction } from "./actions";

const FIELD_TYPES = [
  "SHORT_TEXT",
  "LONG_TEXT",
  "EMAIL",
  "PHONE",
  "NUMBER",
  "CURRENCY",
  "DROPDOWN",
  "MULTI_SELECT",
  "CHECKBOX",
  "RADIO",
  "DATE",
  "FILE",
  "ACKNOWLEDGEMENT",
];

export default async function OnboardingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("settings:manage");
  const params = await searchParams;
  const fields = await prisma.applicationFieldDefinition.findMany({
    where: { tenantId: ctx.tenant.id },
    orderBy: { sortOrder: "asc" },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Onboarding Form</h1>
      <p className="text-sm text-slate-600">
        These fields drive the public application at <code>/apply</code>.
        Conditional fields show only when another field matches one of the
        listed values.
      </p>
      <ErrorNotice message={params.error} />

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Order</th>
              <th className={thClass}>Key</th>
              <th className={thClass}>Label</th>
              <th className={thClass}>Type</th>
              <th className={thClass}>Required</th>
              <th className={thClass}>Condition</th>
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => {
              const condition = parseCondition(field.visibleIf);
              return (
                <tr
                  key={field.id}
                  className={field.isActive ? "" : "opacity-50"}
                >
                  <td className={tdClass}>{field.sortOrder}</td>
                  <td className={tdClass}>
                    <code className="text-xs">{field.key}</code>
                  </td>
                  <td className={tdClass}>{field.label}</td>
                  <td className={`${tdClass} text-xs`}>
                    {field.type}
                    {parseOptions(field.options).length
                      ? ` (${parseOptions(field.options).join(", ")})`
                      : ""}
                  </td>
                  <td className={tdClass}>{field.required ? "Yes" : "No"}</td>
                  <td className={`${tdClass} text-xs text-slate-500`}>
                    {condition
                      ? `${condition.field} = ${condition.equals.join(" | ")}`
                      : "—"}
                  </td>
                  <td className={tdClass}>
                    <form action={toggleFieldAction}>
                      <input type="hidden" name="key" value={field.key} />
                      <input
                        type="hidden"
                        name="isActive"
                        value={field.isActive ? "false" : "true"}
                      />
                      <button className={secondaryButtonClass}>
                        {field.isActive ? "Disable" : "Enable"}
                      </button>
                    </form>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <Card title="Add or update a field">
        <form action={saveFieldAction} className="grid max-w-2xl gap-3">
          <div className="grid grid-cols-2 gap-3">
            <input
              name="key"
              required
              placeholder="field_key (snake_case)"
              className={inputClass}
            />
            <input
              name="label"
              required
              placeholder="Label shown to applicants"
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <select
              name="type"
              className="rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              {FIELD_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
            <input
              name="sortOrder"
              type="number"
              placeholder="Sort order"
              className={inputClass}
            />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="required" /> Required
            </label>
          </div>
          <textarea
            name="options"
            rows={2}
            placeholder="Options for dropdown/radio/multi-select — one per line"
            className={inputClass}
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              name="visibleIfField"
              placeholder="Show only if field key…"
              className={inputClass}
            />
            <input
              name="visibleIfValues"
              placeholder="…equals any of (comma-separated)"
              className={inputClass}
            />
          </div>
          <input
            name="helpText"
            placeholder="Help text (optional)"
            className={inputClass}
          />
          <button className={buttonClass}>Save field</button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          Using an existing key updates that field. Well-known keys
          (legal_business_name, ein, npi_number, …) map onto the customer
          record at approval.
        </p>
      </Card>
    </div>
  );
}
