// Transactional email abstraction. Production will use Maileroo with
// per-tenant branded sending domains (codex §49); domain logic must never
// couple to a specific provider. In development, mail is logged to stdout.

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  tenantId?: string;
}

export interface MailProvider {
  send(message: MailMessage): Promise<void>;
}

class ConsoleMailProvider implements MailProvider {
  async send(message: MailMessage): Promise<void> {
    console.log(
      `[mail] to=${message.to} tenant=${message.tenantId ?? "-"} subject="${message.subject}"\n${message.text}`,
    );
  }
}

const provider: MailProvider = new ConsoleMailProvider();

export async function sendMail(message: MailMessage): Promise<void> {
  await provider.send(message);
}
