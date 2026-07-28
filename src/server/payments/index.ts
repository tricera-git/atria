import { randomBytes } from "node:crypto";
import type {
  ChargeInput,
  ChargeResult,
  PaymentGateway,
  RefundInput,
  RefundResult,
  VaultMethodInput,
  VaultMethodResult,
} from "./gateway";
import { AcceptBlueGateway } from "./accept-blue";

export type { PaymentGateway } from "./gateway";

// Development stub: deterministic, no external calls, never touches real
// payment data. A method whose label contains "fail" declines every charge —
// used by tests and manual QA for the failure path.
class DevStubGateway implements PaymentGateway {
  readonly name = "dev_stub";

  async vaultMethod(input: VaultMethodInput): Promise<VaultMethodResult> {
    void input;
    return {
      gatewayCustomerId: `devcus_${randomBytes(6).toString("hex")}`,
      gatewayMethodId: `devpm_${randomBytes(6).toString("hex")}`,
    };
  }

  async charge(input: ChargeInput): Promise<ChargeResult> {
    if (input.orderRef.toLowerCase().includes("fail")) {
      return { ok: false, error: "Card declined (dev stub)" };
    }
    return {
      ok: true,
      transactionId: `devtxn_${randomBytes(8).toString("hex")}`,
    };
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    void input;
    return { ok: true, refundId: `devref_${randomBytes(8).toString("hex")}` };
  }
}

// Declines charges for methods flagged as failing (label contains "fail").
// The flag travels via gatewayMethodId prefix so the stub stays stateless.
class DevStubFailAwareGateway extends DevStubGateway {
  async charge(input: ChargeInput): Promise<ChargeResult> {
    if (input.gatewayMethodId.startsWith("devpm_fail")) {
      return { ok: false, error: "Card declined (dev stub)" };
    }
    return super.charge(input);
  }

  async vaultMethod(input: VaultMethodInput): Promise<VaultMethodResult> {
    const base = await super.vaultMethod(input);
    if (input.label.toLowerCase().includes("fail")) {
      return { ...base, gatewayMethodId: `devpm_fail_${randomBytes(4).toString("hex")}` };
    }
    return base;
  }
}

let gateway: PaymentGateway | null = null;

export function getPaymentGateway(): PaymentGateway {
  if (!gateway) {
    const apiKey = process.env.ACCEPT_BLUE_API_KEY;
    const pin = process.env.ACCEPT_BLUE_PIN;
    gateway =
      apiKey && pin
        ? new AcceptBlueGateway(apiKey, pin)
        : new DevStubFailAwareGateway();
  }
  return gateway;
}
