// Shared trigger/condition/action registries for the automation engine —
// imported by both the server engine and the admin rule-builder UI.

export const TRIGGERS: { key: string; label: string; timeBased?: boolean }[] = [
  { key: "customer.created", label: "Customer created" },
  { key: "customer.approved", label: "Customer approved" },
  { key: "application.submitted", label: "Application submitted" },
  { key: "application.declined", label: "Application declined" },
  { key: "order.created", label: "Order placed" },
  { key: "order.paid", label: "Order paid" },
  { key: "order.shipped", label: "Order shipped" },
  { key: "order.delivered", label: "Order delivered" },
  { key: "order.refunded", label: "Order refunded" },
  { key: "payment.failed", label: "Payment failed" },
  { key: "customer.tier_changed", label: "Tier changed" },
  { key: "loyalty.earned", label: "Loyalty points earned" },
  { key: "loyalty.redeemed", label: "Loyalty points redeemed" },
  { key: "store_credit.created", label: "Store credit issued" },
  { key: "inventory.updated", label: "Inventory updated" },
  { key: "price.updated", label: "Price updated" },
  { key: "webhook.failed", label: "Webhook failure" },
  { key: "cart.abandoned", label: "Abandoned cart (time-based)", timeBased: true },
  { key: "customer.no_purchase", label: "No purchase in X days (time-based)", timeBased: true },
];

export const CONDITION_FIELDS: { key: string; label: string; numeric?: boolean }[] = [
  { key: "order_total", label: "Order total", numeric: true },
  { key: "lifetime_sales", label: "Customer lifetime sales", numeric: true },
  { key: "order_count", label: "Customer order count", numeric: true },
  { key: "days_since_last_order", label: "Days since last order", numeric: true },
  { key: "customer_tier", label: "Customer tier" },
  { key: "customer_tag", label: "Customer tag" },
  { key: "sku_code", label: "SKU code (in event)" },
  { key: "family_slug", label: "Product family (in event)" },
  { key: "assigned_rep_email", label: "Assigned sales rep email" },
  { key: "cart_idle_hours", label: "Cart idle hours (abandoned cart)", numeric: true },
];

export const OPERATORS = ["=", "!=", ">=", ">", "<=", "<", "contains"] as const;

export const ACTION_TYPES: {
  key: string;
  label: string;
  mutating?: boolean;
  configLabel?: string;
}[] = [
  { key: "email_staff", label: "Email tenant staff", configLabel: "Staff email address" },
  { key: "email_customer", label: "Email customer (org owners)", configLabel: "Message" },
  { key: "webhook", label: "Send webhook (automation.triggered)" },
  { key: "add_customer_tag", label: "Add customer tag", configLabel: "Tag" },
  { key: "change_tier", label: "Change tier (mutating)", mutating: true, configLabel: "Tier name" },
  { key: "suspend_customer", label: "Suspend account (mutating)", mutating: true },
];

export interface RuleCondition {
  field: string;
  op: (typeof OPERATORS)[number];
  value: string;
}

export interface RuleAction {
  type: string;
  config?: string;
}
