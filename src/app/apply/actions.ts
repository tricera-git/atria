"use server";

import { redirect } from "next/navigation";
import { getActiveTenant } from "@/server/tenant-context";
import { submitApplication, SubmissionError } from "@/server/applications";

export async function submitApplicationAction(
  formData: FormData,
): Promise<void> {
  const tenant = await getActiveTenant();
  if (!tenant || tenant.status !== "ACTIVE") {
    redirect("/apply?error=" + encodeURIComponent("Applications are not open."));
  }
  const values: Record<string, unknown> = {};
  for (const key of new Set(formData.keys())) {
    if (key === "email" || key.startsWith("$")) continue;
    const all = formData.getAll(key).map(String);
    values[key] = all.length > 1 ? all : all[0];
  }
  try {
    await submitApplication(
      tenant.id,
      String(formData.get("email") ?? ""),
      values,
    );
  } catch (error) {
    const message =
      error instanceof SubmissionError
        ? error.errors.join(" ")
        : "Something went wrong. Please try again.";
    redirect("/apply?error=" + encodeURIComponent(message));
  }
  redirect("/apply?submitted=1");
}
