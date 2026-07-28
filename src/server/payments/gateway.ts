// Payment gateway abstraction (codex §54): commerce logic depends only on
// this interface so a future tenant can use a different processor without
// rewriting checkout. The platform NEVER sees or stores PAN/account numbers —
// vaulting happens via gateway-hosted tokenization, and we keep only vault
// ids plus safe display metadata.

export interface VaultMethodInput {
  tenantId: string;
  customerOrgId: string;
  type: "CARD" | "ACH";
  // Token produced by the gateway's hosted tokenization form (production).
  // The dev stub accepts any value.
  token: string;
  label: string;
  last4?: string;
  expMonth?: number;
  expYear?: number;
}

export interface VaultMethodResult {
  gatewayCustomerId: string;
  gatewayMethodId: string;
}

export interface ChargeInput {
  tenantId: string;
  gatewayCustomerId: string;
  gatewayMethodId: string;
  // Decimal string, e.g. "175.00"
  amount: string;
  orderRef: string;
}

export type ChargeResult =
  | { ok: true; transactionId: string }
  | { ok: false; error: string };

export interface RefundInput {
  tenantId: string;
  transactionId: string;
  amount: string;
}

export type RefundResult =
  | { ok: true; refundId: string }
  | { ok: false; error: string };

export interface PaymentGateway {
  readonly name: string;
  vaultMethod(input: VaultMethodInput): Promise<VaultMethodResult>;
  charge(input: ChargeInput): Promise<ChargeResult>;
  refund(input: RefundInput): Promise<RefundResult>;
}
