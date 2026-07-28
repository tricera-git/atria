// Shared helpers for the tenant-configurable application form (codex §9).
// Used by the public form renderer, submission validation, and the admin
// form builder.

export interface FieldCondition {
  field: string;
  equals: string[];
}

export interface FieldDefinitionLike {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options: unknown;
  visibleIf: unknown;
}

export function parseOptions(options: unknown): string[] {
  return Array.isArray(options) ? options.map(String) : [];
}

export function parseCondition(visibleIf: unknown): FieldCondition | null {
  if (
    visibleIf &&
    typeof visibleIf === "object" &&
    "field" in visibleIf &&
    "equals" in visibleIf &&
    Array.isArray((visibleIf as FieldCondition).equals)
  ) {
    return {
      field: String((visibleIf as FieldCondition).field),
      equals: (visibleIf as FieldCondition).equals.map(String),
    };
  }
  return null;
}

export function isFieldVisible(
  field: FieldDefinitionLike,
  values: Record<string, unknown>,
): boolean {
  const condition = parseCondition(field.visibleIf);
  if (!condition) return true;
  const current = values[condition.field];
  if (Array.isArray(current)) {
    return current.some((v) => condition.equals.includes(String(v)));
  }
  return condition.equals.includes(String(current ?? ""));
}

// Validates submitted values against the active field definitions. Hidden
// fields (per conditions) are never required and their values are dropped.
export function validateSubmission(
  fields: FieldDefinitionLike[],
  values: Record<string, unknown>,
): { data: Record<string, unknown>; errors: string[] } {
  const data: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const field of fields) {
    if (!isFieldVisible(field, values)) continue;
    const raw = values[field.key];
    const isEmpty =
      raw === undefined ||
      raw === null ||
      raw === "" ||
      (Array.isArray(raw) && raw.length === 0) ||
      (field.type === "ACKNOWLEDGEMENT" && raw !== true && raw !== "true");
    if (isEmpty) {
      if (field.required) errors.push(`${field.label} is required.`);
      continue;
    }
    if (
      ["DROPDOWN", "RADIO"].includes(field.type) &&
      !parseOptions(field.options).includes(String(raw))
    ) {
      errors.push(`${field.label} has an invalid selection.`);
      continue;
    }
    data[field.key] =
      field.type === "ACKNOWLEDGEMENT"
        ? true
        : Array.isArray(raw)
          ? raw.map(String)
          : String(raw);
  }
  return { data, errors };
}
