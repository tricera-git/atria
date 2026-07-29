import { requireTenantStaff } from "@/server/context";
import {
  expectedDnsRecords,
  getEmailSenderConfig,
} from "@/server/email-config";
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
import { updateSenderAction, verifyDnsAction } from "./actions";

function Check({ ok }: { ok: boolean }) {
  return ok ? (
    <span className="text-emerald-600">✓ verified</span>
  ) : (
    <span className="text-slate-400">not verified</span>
  );
}

export default async function EmailSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("settings:manage");
  const params = await searchParams;
  const config = await getEmailSenderConfig(ctx.tenant.id);
  const records = config?.domain ? expectedDnsRecords(config.domain) : [];

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Email sending</h1>
        <p className="mt-1 text-sm text-slate-600">
          Transactional mail is sent via Maileroo. Configure a branded sender
          on your own domain, publish the DNS records, then verify.
        </p>
      </div>
      <ErrorNotice message={params.error} />

      <Card title="Sender">
        <form action={updateSenderAction} className="flex flex-wrap items-end gap-3">
          <label className="block text-xs font-medium text-slate-600">
            Sender name
            <input
              name="senderName"
              defaultValue={config?.senderName ?? ""}
              placeholder="FYF Medical"
              className={`${inputClass} mt-1 w-56`}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Sender email
            <input
              name="senderEmail"
              type="email"
              defaultValue={config?.senderEmail ?? ""}
              placeholder="orders@fyfmedical.com"
              className={`${inputClass} mt-1 w-72`}
            />
          </label>
          <button className={buttonClass}>Save</button>
        </form>
      </Card>

      {config?.domain ? (
        <Card title={`DNS records for ${config.domain}`}>
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Record</th>
                <th className={thClass}>Host</th>
                <th className={thClass}>Type</th>
                <th className={thClass}>Value</th>
                <th className={thClass}>Status</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.kind}>
                  <td className={`${tdClass} font-medium`}>{record.kind}</td>
                  <td className={`${tdClass} text-xs`}>
                    <code>{record.host}</code>
                  </td>
                  <td className={`${tdClass} text-xs`}>{record.type}</td>
                  <td className={`${tdClass} text-xs`}>
                    <code className="break-all">{record.value}</code>
                  </td>
                  <td className={`${tdClass} text-xs`}>
                    <Check
                      ok={
                        record.kind === "SPF"
                          ? (config.spfVerified ?? false)
                          : record.kind === "DKIM"
                            ? (config.dkimVerified ?? false)
                            : (config.dmarcFound ?? false)
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form action={verifyDnsAction} className="mt-3">
            <button className={secondaryButtonClass}>Verify DNS now</button>
            <span className="ml-3 text-xs text-slate-500">
              {config.lastCheckedAt
                ? `Last checked ${config.lastCheckedAt.toISOString().replace("T", " ").slice(0, 16)}`
                : "Never checked"}
            </span>
          </form>
          <p className="mt-2 text-xs text-slate-500">
            DMARC is a recommendation — mail still sends without it, but
            deliverability improves with all three records in place.
          </p>
        </Card>
      ) : (
        <p className="text-sm text-slate-500">
          Save a sender email to see the DNS records for its domain.
        </p>
      )}
    </div>
  );
}
