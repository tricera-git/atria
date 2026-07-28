import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { parseCondition, parseOptions } from "@/lib/application-fields";
import { Card, ErrorNotice, buttonClass, inputClass } from "@/components/ui";
import { FormBuilder } from "./form-builder";
import { saveFieldAction } from "./actions";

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
  searchParams: Promise<{ error?: string; edit?: string }>;
}) {
  const ctx = await requireTenantStaff("settings:manage");
  const params = await searchParams;
  const fields = await prisma.applicationFieldDefinition.findMany({
    where: { tenantId: ctx.tenant.id },
    orderBy: { sortOrder: "asc" },
  });
  const editing = params.edit
    ? (fields.find((field) => field.key === params.edit) ?? null)
    : null;
  const editingCondition = editing ? parseCondition(editing.visibleIf) : null;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Customer Onboarding Form</h1>
      <p className="text-sm text-slate-600">
        These fields drive the public application at <code>/apply</code>.
        Conditional fields show only when another field matches one of the
        listed values.
      </p>
      <ErrorNotice message={params.error} />

      <Card title="Form layout">
        <FormBuilder
          fields={fields.map((field) => {
            const condition = parseCondition(field.visibleIf);
            return {
              key: field.key,
              label: field.label,
              type: field.type,
              required: field.required,
              condition: condition
                ? `${condition.field} = ${condition.equals.join(" | ")}`
                : null,
              helpText: field.helpText,
              span: field.span,
              isActive: field.isActive,
            };
          })}
        />
      </Card>

      <div id="field-properties">
        <Card
          title={
            editing
              ? `Field properties — editing "${editing.label}"`
              : "Add a field"
          }
        >
          <form action={saveFieldAction} className="grid max-w-2xl gap-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-600">
                Field key (snake_case{editing ? ", changing it creates a new field" : ""})
                <input
                  name="key"
                  required
                  defaultValue={editing?.key ?? ""}
                  placeholder="e.g. years_in_business"
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Label shown to applicants
                <input
                  name="label"
                  required
                  defaultValue={editing?.label ?? ""}
                  className={`${inputClass} mt-1`}
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className="text-xs font-medium text-slate-600">
                Field type
                <select
                  name="type"
                  defaultValue={editing?.type ?? "SHORT_TEXT"}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-2 text-sm"
                >
                  {FIELD_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-600">
                Sort order
                <input
                  name="sortOrder"
                  type="number"
                  defaultValue={editing?.sortOrder ?? (fields.length + 1) * 10}
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="mt-5 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="required"
                  defaultChecked={editing?.required ?? false}
                />{" "}
                Required
              </label>
            </div>
            <label className="text-xs font-medium text-slate-600">
              Options for dropdown/radio/multi-select — one per line
              <textarea
                name="options"
                rows={2}
                defaultValue={
                  editing ? parseOptions(editing.options).join("\n") : ""
                }
                className={`${inputClass} mt-1`}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-600">
                Show only if field key…
                <input
                  name="visibleIfField"
                  defaultValue={editingCondition?.field ?? ""}
                  placeholder="e.g. business_type"
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                …equals any of (comma-separated)
                <input
                  name="visibleIfValues"
                  defaultValue={editingCondition?.equals.join(", ") ?? ""}
                  placeholder="e.g. Medical Practice, Med Spa"
                  className={`${inputClass} mt-1`}
                />
              </label>
            </div>
            <label className="text-xs font-medium text-slate-600">
              Help text (optional)
              <input
                name="helpText"
                defaultValue={editing?.helpText ?? ""}
                className={`${inputClass} mt-1`}
              />
            </label>
            <button className={buttonClass}>
              {editing ? "Save field" : "Add field"}
            </button>
          </form>
          <p className="mt-2 text-xs text-slate-500">
            Position and width are set visually in the layout above. Well-known
            keys (legal_business_name, ein, npi_number, …) map onto the
            customer record at approval.
          </p>
        </Card>
      </div>
    </div>
  );
}
