import { requireTenantStaff } from "@/server/context";
import { Card, buttonClass, inputClass } from "@/components/ui";
import { updateBrandingAction } from "../actions";

export default async function SettingsPage() {
  const ctx = await requireTenantStaff("settings:manage");
  const branding = ctx.tenant.branding;

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Settings</h1>
      <Card title="Branding">
        <form action={updateBrandingAction} className="space-y-3">
          <label className="block text-sm font-medium">
            Storefront name
            <input
              name="storefrontName"
              defaultValue={branding?.storefrontName ?? ""}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-sm font-medium">
            Support email
            <input
              name="supportEmail"
              type="email"
              defaultValue={branding?.supportEmail ?? ""}
              className={`${inputClass} mt-1`}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-medium">
              Primary color
              <input
                name="primaryColor"
                placeholder="#0f172a"
                defaultValue={branding?.primaryColor ?? ""}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="block text-sm font-medium">
              Accent color
              <input
                name="accentColor"
                placeholder="#3b82f6"
                defaultValue={branding?.accentColor ?? ""}
                className={`${inputClass} mt-1`}
              />
            </label>
          </div>
          <label className="block text-sm font-medium">
            Legal footer
            <textarea
              name="legalFooter"
              rows={3}
              defaultValue={branding?.legalFooter ?? ""}
              className={`${inputClass} mt-1`}
            />
          </label>
          <button className={buttonClass}>Save</button>
        </form>
      </Card>
      <Card title="More settings">
        <ul className="space-y-1 text-sm">
          <li>
            <a href="/admin/settings/onboarding" className="underline">
              Onboarding form fields
            </a>
          </li>
          <li>
            <a href="/admin/settings/policies" className="underline">
              Policies (Terms, Shipping, Refund, Privacy)
            </a>
          </li>
          <li>
            <a href="/admin/settings/automations" className="underline">
              Automations
            </a>
          </li>
          <li>
            <a href="/admin/settings/integrations" className="underline">
              Integrations (API keys, webhooks, inventory sync, email)
            </a>
          </li>
          <li>
            <a href="/admin/settings/health" className="underline">
              System health
            </a>
          </li>
        </ul>
      </Card>
      <p className="text-xs text-slate-500">
        Custom domains and payment processor configuration arrive in a later
        phase.
      </p>
    </div>
  );
}
