import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { getInventorySyncConfig } from "@/server/inventory-sync";
import { getEmailSenderConfig } from "@/server/email-config";
import { Card } from "@/components/ui";

// Hub for the integration surfaces: API keys, webhooks, inventory sync, email.
export default async function IntegrationsPage() {
  const ctx = await requireTenantStaff("settings:manage");
  const [keyCount, endpointCount, syncConfig, emailConfig] = await Promise.all([
    prisma.apiKey.count({
      where: { tenantId: ctx.tenant.id, revokedAt: null },
    }),
    prisma.webhookEndpoint.count({
      where: { tenantId: ctx.tenant.id, isActive: true },
    }),
    getInventorySyncConfig(ctx.tenant.id),
    getEmailSenderConfig(ctx.tenant.id),
  ]);

  const sections = [
    {
      href: "/admin/settings/api-keys",
      title: "API keys",
      detail: `${keyCount} active key${keyCount === 1 ? "" : "s"} · REST API at /api/v1`,
    },
    {
      href: "/admin/settings/webhooks",
      title: "Webhooks",
      detail: `${endpointCount} active endpoint${endpointCount === 1 ? "" : "s"} · signed, retried, replayable`,
    },
    {
      href: "/admin/settings/inventory",
      title: "Inventory sync",
      detail:
        syncConfig?.mode === "EXTERNAL"
          ? `External · every ${syncConfig.intervalMinutes}m · last ${syncConfig.lastStatus ?? "never"}`
          : "Native inventory",
    },
    {
      href: "/admin/settings/email",
      title: "Email sending",
      detail: emailConfig?.senderEmail
        ? `${emailConfig.senderEmail} · SPF ${emailConfig.spfVerified ? "✓" : "—"} DKIM ${emailConfig.dkimVerified ? "✓" : "—"} DMARC ${emailConfig.dmarcFound ? "✓" : "—"}`
        : "Default sender (configure a branded domain)",
    },
  ];

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Integrations</h1>
      <div className="grid gap-3">
        {sections.map((section) => (
          <Link key={section.href} href={section.href}>
            <Card>
              <div className="text-sm font-medium text-slate-800">
                {section.title}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">{section.detail}</div>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
