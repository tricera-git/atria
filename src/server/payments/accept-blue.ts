import type {
  ChargeInput,
  ChargeResult,
  PaymentGateway,
  RefundInput,
  RefundResult,
  VaultMethodInput,
  VaultMethodResult,
} from "./gateway";

// Accept.Blue adapter (codex §54). Uses the customer-vault / tokenization
// pattern: the storefront collects payment details through Accept.Blue's
// hosted tokenization (never our servers), we exchange the resulting nonce
// for vault ids, and charges reference the saved method.
//
// Activated when ACCEPT_BLUE_API_KEY + ACCEPT_BLUE_PIN are configured;
// otherwise the factory falls back to the development stub (per codex §82:
// adapter without coupling domain logic to the stub).

const BASE_URL =
  process.env.ACCEPT_BLUE_BASE_URL ?? "https://api.accept.blue/api/v2";

export class AcceptBlueGateway implements PaymentGateway {
  readonly name = "accept_blue";
  private readonly authHeader: string;

  constructor(apiKey: string, pin: string) {
    this.authHeader = `Basic ${Buffer.from(`${apiKey}:${pin}`).toString("base64")}`;
  }

  private async request<T>(path: string, body: unknown): Promise<T> {
    const response = await fetch(`${BASE_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: this.authHeader,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Accept.Blue ${path} failed (${response.status}): ${text.slice(0, 300)}`);
    }
    return (await response.json()) as T;
  }

  async vaultMethod(input: VaultMethodInput): Promise<VaultMethodResult> {
    const customer = await this.request<{ id: number }>("/customers", {
      identifier: `${input.tenantId}:${input.customerOrgId}`,
    });
    const method = await this.request<{ id: number }>(
      `/customers/${customer.id}/payment-methods`,
      { source: input.token },
    );
    return {
      gatewayCustomerId: String(customer.id),
      gatewayMethodId: String(method.id),
    };
  }

  async charge(input: ChargeInput): Promise<ChargeResult> {
    try {
      const result = await this.request<{
        status: string;
        reference_number?: number;
        error_message?: string;
      }>("/transactions/charge", {
        amount: Number(input.amount),
        source: `pm-${input.gatewayMethodId}`,
        transaction_details: { invoice_number: input.orderRef },
      });
      if (result.status?.toLowerCase() === "approved") {
        return { ok: true, transactionId: String(result.reference_number) };
      }
      return {
        ok: false,
        error: result.error_message ?? `Charge ${result.status}`,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Gateway error",
      };
    }
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    try {
      const result = await this.request<{
        status: string;
        reference_number?: number;
        error_message?: string;
      }>("/transactions/refund", {
        reference_number: Number(input.transactionId),
        amount: Number(input.amount),
      });
      if (result.status?.toLowerCase() === "approved") {
        return { ok: true, refundId: String(result.reference_number) };
      }
      return {
        ok: false,
        error: result.error_message ?? `Refund ${result.status}`,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Gateway error",
      };
    }
  }
}
