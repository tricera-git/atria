import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { parseCondition, parseOptions } from "@/lib/application-fields";
import { Card } from "@/components/ui";
import { FormBuilder } from "./form-builder";

export default async function OnboardingSettingsPage() {
  const ctx = await requireTenantStaff("settings:manage");
  const fields = await prisma.applicationFieldDefinition.findMany({
    where: { tenantId: ctx.tenant.id },
    orderBy: { sortOrder: "asc" },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Customer Onboarding Form</h1>
      <p className="text-sm text-slate-600">
        These fields drive the public application at <code>/apply</code>. Drag
        field types onto the canvas, click Edit on a field to change its
        properties, and set conditional visibility so a field only shows when
        another answer matches.
      </p>

      <Card title="Form layout">
        <FormBuilder
          fields={fields.map((field) => {
            const condition = parseCondition(field.visibleIf);
            return {
              key: field.key,
              label: field.label,
              type: field.type,
              required: field.required,
              options: parseOptions(field.options),
              visibleIfField: condition?.field ?? null,
              visibleIfValues: condition?.equals ?? [],
              helpText: field.helpText,
              span: field.span,
              isActive: field.isActive,
            };
          })}
        />
      </Card>

      <p className="text-xs text-slate-500">
        Well-known keys (legal_business_name, ein, npi_number, …) map onto the
        customer record at approval.
      </p>
    </div>
  );
}
