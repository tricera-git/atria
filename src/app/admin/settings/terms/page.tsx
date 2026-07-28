import { redirect } from "next/navigation";

// Terms & Conditions moved into the unified Policies screen.
export default function TermsSettingsPage() {
  redirect("/admin/settings/policies?type=TERMS");
}
