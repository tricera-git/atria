"use client";

import { useState } from "react";
import { isFieldVisible, parseOptions } from "@/lib/application-fields";
import { buttonClass, inputClass } from "@/components/ui";

export interface FieldSpec {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options: unknown;
  visibleIf: unknown;
  helpText: string | null;
  span: number;
}

// Renders the tenant-configured application form with conditional visibility
// (codex §9.1). Validation is authoritative on the server; this only drives
// which fields display.
export function ApplyForm({
  fields,
  action,
}: {
  fields: FieldSpec[];
  action: (formData: FormData) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, unknown>>({});

  function setValue(key: string, value: unknown) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  return (
    <form action={action} className="grid grid-cols-12 gap-4">
      <label className="app-field block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
        Contact email
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          className={`${inputClass} mt-1`}
        />
        <span className="mt-1 block text-[11px] font-normal normal-case tracking-normal text-brand-faint">
          Your account and application updates use this address.
        </span>
      </label>

      {fields.map((field) => {
        if (!isFieldVisible(field, values)) return null;
        const options = parseOptions(field.options);
        const requiredMark = field.required ? " *" : "";
        return (
          <div
            key={field.key}
            className="app-field"
            style={{ "--span": field.span } as React.CSSProperties}
          >
            {field.type === "ACKNOWLEDGEMENT" || field.type === "CHECKBOX" ? (
              <label className="flex items-start gap-2 text-[13px] font-medium normal-case tracking-normal text-brand-ink">
                <input
                  type="checkbox"
                  name={field.key}
                  value="true"
                  required={field.required && field.type === "ACKNOWLEDGEMENT"}
                  onChange={(e) => setValue(field.key, e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  {field.label}
                  {requiredMark}
                </span>
              </label>
            ) : field.type === "LONG_TEXT" ? (
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                {field.label}
                {requiredMark}
                <textarea
                  name={field.key}
                  rows={3}
                  required={field.required}
                  onChange={(e) => setValue(field.key, e.target.value)}
                  className={`${inputClass} mt-1`}
                />
              </label>
            ) : field.type === "DROPDOWN" ? (
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                {field.label}
                {requiredMark}
                <select
                  name={field.key}
                  required={field.required}
                  defaultValue=""
                  onChange={(e) => setValue(field.key, e.target.value)}
                  className={`${inputClass} mt-1`}
                >
                  <option value="" disabled>
                    Select…
                  </option>
                  {options.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            ) : field.type === "RADIO" ? (
              <fieldset className="text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                <legend>
                  {field.label}
                  {requiredMark}
                </legend>
                <div className="mt-1 space-y-1">
                  {options.map((option) => (
                    <label key={option} className="flex items-center gap-2 text-[13px] font-normal normal-case tracking-normal text-brand-ink">
                      <input
                        type="radio"
                        name={field.key}
                        value={option}
                        required={field.required}
                        onChange={(e) => setValue(field.key, e.target.value)}
                      />
                      {option}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : field.type === "MULTI_SELECT" ? (
              <fieldset className="text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                <legend>
                  {field.label}
                  {requiredMark}
                </legend>
                <div className="mt-1 space-y-1">
                  {options.map((option) => (
                    <label key={option} className="flex items-center gap-2 text-[13px] font-normal normal-case tracking-normal text-brand-ink">
                      <input type="checkbox" name={field.key} value={option} />
                      {option}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : field.type === "FILE" ? (
              <p className="text-[12px] normal-case tracking-normal text-brand-muted">
                {field.label}: document upload will be requested after review.
              </p>
            ) : (
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                {field.label}
                {requiredMark}
                <input
                  name={field.key}
                  type={
                    field.type === "EMAIL"
                      ? "email"
                      : field.type === "NUMBER" || field.type === "CURRENCY"
                        ? "number"
                        : field.type === "DATE"
                          ? "date"
                          : field.type === "PHONE"
                            ? "tel"
                            : "text"
                  }
                  step={field.type === "CURRENCY" ? "0.01" : undefined}
                  required={field.required}
                  onChange={(e) => setValue(field.key, e.target.value)}
                  className={`${inputClass} mt-1`}
                />
              </label>
            )}
            {field.helpText ? (
              <p className="mt-1 text-[11px] normal-case tracking-normal text-brand-faint">{field.helpText}</p>
            ) : null}
          </div>
        );
      })}

      <button
        type="submit"
        className={`${buttonClass} app-field w-full`}
      >
        Submit application
      </button>
    </form>
  );
}
