// Transactional email abstraction. Production will use Maileroo with
// per-tenant branded sending domains (codex §49); domain logic must never
// couple to a specific provider. In development, mail is logged to stdout.

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  tenantId?: string;
  from?: string;
}

export interface MailProvider {
  send(message: MailMessage): Promise<void>;
}

class ConsoleMailProvider implements MailProvider {
  async send(message: MailMessage): Promise<void> {
    console.log(
      `[mail] from=${message.from ?? "default"} to=${message.to} tenant=${message.tenantId ?? "-"} subject="${message.subject}"\n${message.text}`,
    );
  }
}

const provider: MailProvider = new ConsoleMailProvider();

export async function sendMail(message: MailMessage): Promise<void> {
  // Tenant-branded sender (codex §49) when one is configured.
  let from = message.from;
  if (!from && message.tenantId) {
    try {
      const { prisma } = await import("@/lib/prisma");
      const config = await prisma.emailSenderConfig.findUnique({
        where: { tenantId: message.tenantId },
      });
      if (config?.senderEmail) {
        from = config.senderName
          ? `${config.senderName} <${config.senderEmail}>`
          : config.senderEmail;
      }
    } catch {
      // Sender lookup is cosmetic — never block mail on it.
    }
  }
  await provider.send({ ...message, from });
}
