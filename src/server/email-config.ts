import { resolveTxt, resolveCname } from "node:dns/promises";
import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";

// Branded sending domain configuration (codex §49). Maileroo is the provider;
// we surface the DNS records the tenant must publish and verify them with
// live DNS lookups. Verification results are informational — mail still flows
// through the provider either way.

export const DKIM_SELECTOR = "mlr";

export function expectedDnsRecords(domain: string) {
  return [
    {
      kind: "SPF",
      host: domain,
      type: "TXT",
      value: "v=spf1 include:_spf.maileroo.com ~all",
    },
    {
      kind: "DKIM",
      host: `${DKIM_SELECTOR}._domainkey.${domain}`,
      type: "CNAME",
      value: `${DKIM_SELECTOR}.domainkey.maileroo.com`,
    },
    {
      kind: "DMARC",
      host: `_dmarc.${domain}`,
      type: "TXT",
      value: "v=DMARC1; p=quarantine; adkim=r; aspf=r",
    },
  ];
}

export async function getEmailSenderConfig(tenantId: string) {
  return prisma.emailSenderConfig.findUnique({ where: { tenantId } });
}

export async function updateEmailSender(
  tenantId: string,
  input: { senderName: string; senderEmail: string },
  actorUserId: string,
): Promise<void> {
  const senderEmail = input.senderEmail.trim().toLowerCase();
  const domain = senderEmail.split("@")[1];
  if (senderEmail && !domain) throw new Error("Enter a valid sender email.");
  await prisma.emailSenderConfig.upsert({
    where: { tenantId },
    update: {
      senderName: input.senderName.trim() || null,
      senderEmail: senderEmail || null,
      domain: domain ?? null,
      // New domain → verification state resets
      spfVerified: false,
      dkimVerified: false,
      dmarcFound: false,
    },
    create: {
      tenantId,
      senderName: input.senderName.trim() || null,
      senderEmail: senderEmail || null,
      domain: domain ?? null,
    },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "email.sender_updated",
    entityType: "EmailSenderConfig",
    entityId: tenantId,
    newValue: { senderEmail, domain: domain ?? null },
  });
}

async function txtContains(host: string, needle: string): Promise<boolean> {
  try {
    const records = await resolveTxt(host);
    return records.some((chunks) => chunks.join("").toLowerCase().includes(needle));
  } catch {
    return false;
  }
}

export async function verifyEmailDns(tenantId: string): Promise<{
  spfVerified: boolean;
  dkimVerified: boolean;
  dmarcFound: boolean;
}> {
  const config = await getEmailSenderConfig(tenantId);
  if (!config?.domain) throw new Error("Set a sender email first.");
  const domain = config.domain;

  const spfVerified = await txtContains(domain, "maileroo");
  const dmarcFound = await txtContains(`_dmarc.${domain}`, "v=dmarc1");
  let dkimVerified = false;
  try {
    const cnames = await resolveCname(`${DKIM_SELECTOR}._domainkey.${domain}`);
    dkimVerified = cnames.length > 0;
  } catch {
    // Some providers publish DKIM as TXT instead of CNAME
    dkimVerified = await txtContains(
      `${DKIM_SELECTOR}._domainkey.${domain}`,
      "v=dkim1",
    );
  }

  await prisma.emailSenderConfig.update({
    where: { tenantId },
    data: { spfVerified, dkimVerified, dmarcFound, lastCheckedAt: new Date() },
  });
  return { spfVerified, dkimVerified, dmarcFound };
}
