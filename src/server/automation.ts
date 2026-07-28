import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { sendMail } from "@/server/mail";
import { emitEvent, type EmittedEvent } from "@/server/events";
import type { Prisma } from "@/generated/prisma/client";

// Generic automation engine (codex §40): TRIGGER → CONDITIONS → ACTIONS.
// Triggers are event type keys; conditions are ANDed field comparisons against
// a context built per event; actions are typed with JSON config. Threshold
// rules fire once per subject (once-on-crossing, §40.5) unless a cooldown
// permits re-firing. Mutating actions require tenant enablement (§40.4).

export {
  TRIGGERS,
  CONDITION_FIELDS,
  OPERATORS,
  ACTION_TYPES,
} from "@/lib/automation-registry";
export type { RuleAction, RuleCondition } from "@/lib/automation-registry";
import {
  TRIGGERS,
  CONDITION_FIELDS,
  ACTION_TYPES,
} from "@/lib/automation-registry";
import type { RuleAction, RuleCondition } from "@/lib/automation-registry";

// ── Rule CRUD ────────────────────────────────────────────────────────────────

export async function saveAutomationRule(
  tenantId: string,
  input: {
    id?: string;
    name: string;
    trigger: string;
    conditions: RuleCondition[];
    actions: RuleAction[];
    fireOnce: boolean;
    cooldownMinutes?: number | null;
  },
  actorUserId: string,
): Promise<{ id: string }> {
  if (!input.name.trim()) throw new Error("Rule name is required.");
  if (!TRIGGERS.some((t) => t.key === input.trigger)) {
    throw new Error("Unknown trigger.");
  }
  if (input.actions.length === 0) throw new Error("Add at least one action.");
  for (const action of input.actions) {
    if (!ACTION_TYPES.some((a) => a.key === action.type)) {
      throw new Error(`Unknown action "${action.type}".`);
    }
  }
  for (const condition of input.conditions) {
    if (!CONDITION_FIELDS.some((f) => f.key === condition.field)) {
      throw new Error(`Unknown condition field "${condition.field}".`);
    }
  }
  const data = {
    name: input.name.trim(),
    trigger: input.trigger,
    conditions: input.conditions as unknown as Prisma.InputJsonValue,
    actions: input.actions as unknown as Prisma.InputJsonValue,
    fireOnce: input.fireOnce,
    cooldownMinutes: input.cooldownMinutes ?? null,
  };
  const rule = input.id
    ? await prisma.automationRule.update({
        where: { id: input.id, tenantId },
        data,
      })
    : await prisma.automationRule.create({
        data: { tenantId, createdById: actorUserId, ...data },
      });
  await audit({
    tenantId,
    actorUserId,
    action: input.id ? "automation.rule_updated" : "automation.rule_created",
    entityType: "AutomationRule",
    entityId: rule.id,
    newValue: { name: rule.name, trigger: rule.trigger },
  });
  return { id: rule.id };
}

export async function setAutomationRuleActive(
  tenantId: string,
  ruleId: string,
  isActive: boolean,
  actorUserId: string,
): Promise<void> {
  await prisma.automationRule.update({
    where: { id: ruleId, tenantId },
    data: { isActive },
  });
  await audit({
    tenantId,
    actorUserId,
    action: isActive ? "automation.rule_enabled" : "automation.rule_disabled",
    entityType: "AutomationRule",
    entityId: ruleId,
  });
}

// ── Condition evaluation ─────────────────────────────────────────────────────

interface ConditionContext {
  order_total?: number;
  lifetime_sales?: number;
  order_count?: number;
  days_since_last_order?: number;
  customer_tier?: string;
  customer_tags?: string[];
  sku_codes?: string[];
  family_slugs?: string[];
  assigned_rep_email?: string;
  cart_idle_hours?: number;
}

const COUNTED_STATUSES = ["RECEIVED", "SHIPPED", "DELIVERED"] as const;

export async function buildConditionContext(
  tenantId: string,
  event: EmittedEvent,
): Promise<ConditionContext> {
  const ctx: ConditionContext = {};
  const data = event.data;
  if (typeof data.total === "number") ctx.order_total = data.total;
  if (Array.isArray(data.skuCodes)) ctx.sku_codes = data.skuCodes as string[];
  if (Array.isArray(data.familySlugs)) {
    ctx.family_slugs = data.familySlugs as string[];
  }
  if (typeof data.cartIdleHours === "number") {
    ctx.cart_idle_hours = data.cartIdleHours;
  }

  const orgId = typeof data.customerOrgId === "string" ? data.customerOrgId : null;
  if (orgId) {
    const org = await prisma.customerOrganization.findFirst({
      where: { id: orgId, tenantId },
      include: { tier: true },
    });
    if (org) {
      ctx.customer_tier = org.tier?.name;
      ctx.customer_tags = Array.isArray(org.tags) ? (org.tags as string[]) : [];
      if (org.assignedSalesRepId) {
        const rep = await prisma.user.findUnique({
          where: { id: org.assignedSalesRepId },
        });
        ctx.assigned_rep_email = rep?.email;
      }
      const aggregate = await prisma.order.aggregate({
        where: {
          tenantId,
          customerOrgId: orgId,
          status: { in: [...COUNTED_STATUSES] },
        },
        _sum: { total: true },
        _count: true,
        _max: { placedAt: true },
      });
      ctx.lifetime_sales = Number(aggregate._sum.total ?? 0);
      ctx.order_count = aggregate._count;
      ctx.days_since_last_order = aggregate._max.placedAt
        ? Math.floor(
            (Date.now() - aggregate._max.placedAt.getTime()) / 86_400_000,
          )
        : undefined;
    }
  }
  return ctx;
}

export function evaluateConditions(
  conditions: RuleCondition[],
  ctx: ConditionContext,
): boolean {
  return conditions.every((condition) => {
    const { field, op, value } = condition;
    // List-valued fields: "=" means membership, "contains" substring-matches
    if (field === "customer_tag" || field === "sku_code" || field === "family_slug") {
      const list =
        field === "customer_tag"
          ? (ctx.customer_tags ?? [])
          : field === "sku_code"
            ? (ctx.sku_codes ?? [])
            : (ctx.family_slugs ?? []);
      const normalized = list.map((entry) => entry.toLowerCase());
      const needle = value.toLowerCase();
      if (op === "=" ) return normalized.includes(needle);
      if (op === "!=") return !normalized.includes(needle);
      if (op === "contains") return normalized.some((entry) => entry.includes(needle));
      return false;
    }
    const raw = ctx[field as keyof ConditionContext];
    if (raw === undefined) return false;
    if (typeof raw === "number") {
      const target = Number(value);
      if (!Number.isFinite(target)) return false;
      switch (op) {
        case "=": return raw === target;
        case "!=": return raw !== target;
        case ">=": return raw >= target;
        case ">": return raw > target;
        case "<=": return raw <= target;
        case "<": return raw < target;
        default: return false;
      }
    }
    const text = String(raw).toLowerCase();
    const needle = value.toLowerCase();
    switch (op) {
      case "=": return text === needle;
      case "!=": return text !== needle;
      case "contains": return text.includes(needle);
      default: return false;
    }
  });
}

// ── Action execution ─────────────────────────────────────────────────────────

interface ActionResult {
  type: string;
  ok: boolean;
  detail: string;
}

async function executeAction(
  tenantId: string,
  rule: { id: string; name: string; trigger: string; createdById: string | null },
  action: RuleAction,
  event: EmittedEvent,
  mutatingEnabled: boolean,
): Promise<ActionResult> {
  const orgId =
    typeof event.data.customerOrgId === "string"
      ? event.data.customerOrgId
      : null;
  const spec = ACTION_TYPES.find((a) => a.key === action.type);
  try {
    if (spec?.mutating && !mutatingEnabled) {
      return {
        type: action.type,
        ok: false,
        detail:
          "Skipped: mutating automation actions are not enabled for this tenant.",
      };
    }
    switch (action.type) {
      case "email_staff": {
        const to = action.config?.trim();
        if (!to) throw new Error("No staff email configured.");
        await sendMail({
          to,
          subject: `[Automation] ${rule.name}`,
          text: `Rule "${rule.name}" fired on ${event.type}.\n\nEvent data:\n${JSON.stringify(event.data, null, 2)}`,
          tenantId,
        });
        return { type: action.type, ok: true, detail: `Emailed ${to}` };
      }
      case "email_customer": {
        if (!orgId) throw new Error("Event has no customer organization.");
        const owners = await prisma.customerMembership.findMany({
          where: { customerOrgId: orgId, role: "OWNER_ADMIN" },
          include: { user: true },
        });
        if (owners.length === 0) throw new Error("Organization has no owners.");
        for (const owner of owners) {
          await sendMail({
            to: owner.user.email,
            subject: rule.name,
            text: action.config?.trim() || `Update from your supplier (${event.type}).`,
            tenantId,
          });
        }
        return {
          type: action.type,
          ok: true,
          detail: `Emailed ${owners.length} owner(s)`,
        };
      }
      case "webhook": {
        await emitEvent(tenantId, "automation.triggered", {
          ruleId: rule.id,
          ruleName: rule.name,
          trigger: rule.trigger,
          sourceEventId: event.id,
          sourceEventType: event.type,
          data: event.data,
        });
        return { type: action.type, ok: true, detail: "automation.triggered emitted" };
      }
      case "add_customer_tag": {
        if (!orgId) throw new Error("Event has no customer organization.");
        const tag = action.config?.trim();
        if (!tag) throw new Error("No tag configured.");
        const org = await prisma.customerOrganization.findFirst({
          where: { id: orgId, tenantId },
        });
        if (!org) throw new Error("Organization not found.");
        const tags = Array.isArray(org.tags) ? (org.tags as string[]) : [];
        if (!tags.includes(tag)) {
          await prisma.customerOrganization.update({
            where: { id: org.id },
            data: { tags: [...tags, tag] },
          });
        }
        return { type: action.type, ok: true, detail: `Tagged "${tag}"` };
      }
      case "change_tier": {
        if (!orgId) throw new Error("Event has no customer organization.");
        const tierName = action.config?.trim();
        if (!tierName) throw new Error("No tier configured.");
        const tier = await prisma.tier.findFirst({
          where: { tenantId, name: { equals: tierName, mode: "insensitive" } },
        });
        if (!tier) throw new Error(`Tier "${tierName}" not found.`);
        const org = await prisma.customerOrganization.findFirst({
          where: { id: orgId, tenantId },
          include: { tier: true },
        });
        if (!org) throw new Error("Organization not found.");
        if (org.tierId === tier.id) {
          return { type: action.type, ok: true, detail: "Already in tier" };
        }
        await prisma.customerOrganization.update({
          where: { id: org.id },
          data: { tierId: tier.id },
        });
        // Mutating actions record before/after + the rule that did it (§40.4)
        await audit({
          tenantId,
          actorUserId: rule.createdById,
          action: "automation.mutating_action",
          entityType: "CustomerOrganization",
          entityId: org.id,
          oldValue: { tier: org.tier?.name ?? null },
          newValue: { tier: tier.name },
          metadata: { ruleId: rule.id, ruleName: rule.name, action: "change_tier" },
        });
        await emitEvent(tenantId, "customer.tier_changed", {
          customerOrgId: org.id,
          fromTier: org.tier?.name ?? null,
          toTier: tier.name,
          source: "automation",
        });
        return { type: action.type, ok: true, detail: `Tier → ${tier.name}` };
      }
      case "suspend_customer": {
        if (!orgId) throw new Error("Event has no customer organization.");
        const org = await prisma.customerOrganization.findFirst({
          where: { id: orgId, tenantId },
        });
        if (!org) throw new Error("Organization not found.");
        if (org.status === "SUSPENDED") {
          return { type: action.type, ok: true, detail: "Already suspended" };
        }
        await prisma.customerOrganization.update({
          where: { id: org.id },
          data: { status: "SUSPENDED" },
        });
        await audit({
          tenantId,
          actorUserId: rule.createdById,
          action: "automation.mutating_action",
          entityType: "CustomerOrganization",
          entityId: org.id,
          oldValue: { status: org.status },
          newValue: { status: "SUSPENDED" },
          metadata: { ruleId: rule.id, ruleName: rule.name, action: "suspend_customer" },
        });
        await emitEvent(tenantId, "customer.suspended", {
          customerOrgId: org.id,
          source: "automation",
        });
        return { type: action.type, ok: true, detail: "Suspended" };
      }
      default:
        throw new Error(`Unknown action "${action.type}".`);
    }
  } catch (error) {
    return {
      type: action.type,
      ok: false,
      detail: error instanceof Error ? error.message : "Action failed.",
    };
  }
}

// ── Engine ───────────────────────────────────────────────────────────────────

export async function runAutomationsForEvent(
  tenantId: string,
  event: EmittedEvent,
): Promise<void> {
  const rules = await prisma.automationRule.findMany({
    where: { tenantId, trigger: event.type, isActive: true },
  });
  if (rules.length === 0) return;
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) return;
  const ctx = await buildConditionContext(tenantId, event);

  for (const rule of rules) {
    try {
      // Explicit subjectKey (e.g. "cart:<id>") wins over the org so per-cart
      // state doesn't collapse onto per-customer state.
      const subjectKey =
        typeof event.data.subjectKey === "string"
          ? event.data.subjectKey
          : typeof event.data.customerOrgId === "string"
            ? event.data.customerOrgId
            : "global";

      // Once-on-crossing / cooldown (§40.5)
      const state = await prisma.automationRuleState.findUnique({
        where: { ruleId_subjectKey: { ruleId: rule.id, subjectKey } },
      });
      if (state) {
        if (rule.fireOnce && !rule.cooldownMinutes) continue;
        if (
          rule.cooldownMinutes &&
          state.lastFiredAt.getTime() > Date.now() - rule.cooldownMinutes * 60_000
        ) {
          continue;
        }
      }

      const conditions = (rule.conditions ?? []) as unknown as RuleCondition[];
      if (!evaluateConditions(conditions, ctx)) continue;

      const actions = (rule.actions ?? []) as unknown as RuleAction[];
      const results: ActionResult[] = [];
      for (const action of actions) {
        results.push(
          await executeAction(
            tenantId,
            rule,
            action,
            event,
            tenant.automationMutatingEnabled,
          ),
        );
      }

      await prisma.automationRuleState.upsert({
        where: { ruleId_subjectKey: { ruleId: rule.id, subjectKey } },
        update: { firedCount: { increment: 1 }, lastFiredAt: new Date() },
        create: {
          ruleId: rule.id,
          subjectKey,
          firedCount: 1,
          lastFiredAt: new Date(),
        },
      });
      await prisma.automationExecution.create({
        data: {
          tenantId,
          ruleId: rule.id,
          eventId: event.id,
          subjectKey,
          results: results as unknown as Prisma.InputJsonValue,
        },
      });
      await audit({
        tenantId,
        actorUserId: null,
        action: "automation.fired",
        entityType: "AutomationRule",
        entityId: rule.id,
        metadata: {
          event: event.type,
          eventId: event.id,
          subjectKey,
          results: results.map((r) => `${r.type}:${r.ok ? "ok" : "fail"}`),
        },
      });
    } catch (error) {
      console.error(`[automation] rule ${rule.id} failed:`, error);
    }
  }
}

// ── Time-based triggers (worker) ─────────────────────────────────────────────
// Synthesizes events for rules whose trigger is not tied to a business action:
// abandoned carts and no-purchase-in-X-days. State rows prevent refiring.

export async function runTimeBasedAutomations(tenantId: string): Promise<void> {
  const rules = await prisma.automationRule.findMany({
    where: {
      tenantId,
      isActive: true,
      trigger: { in: ["cart.abandoned", "customer.no_purchase"] },
    },
  });

  // Emit only when this rule could still fire for the subject — otherwise
  // every worker run would re-emit (and re-deliver webhooks for) the same
  // stale cart or dormant customer.
  const couldFire = async (ruleId: string, fireOnce: boolean, cooldown: number | null, subjectKey: string) => {
    const state = await prisma.automationRuleState.findUnique({
      where: { ruleId_subjectKey: { ruleId, subjectKey } },
    });
    if (!state) return true;
    if (fireOnce && !cooldown) return false;
    if (cooldown) {
      return state.lastFiredAt.getTime() <= Date.now() - cooldown * 60_000;
    }
    return true;
  };

  for (const rule of rules) {
    const conditions = (rule.conditions ?? []) as unknown as RuleCondition[];
    if (rule.trigger === "cart.abandoned") {
      const idleCondition = conditions.find((c) => c.field === "cart_idle_hours");
      const idleHours = idleCondition ? Number(idleCondition.value) || 24 : 24;
      const cutoff = new Date(Date.now() - idleHours * 3_600_000);
      const carts = await prisma.cart.findMany({
        where: {
          tenantId,
          status: "ACTIVE",
          updatedAt: { lte: cutoff },
          items: { some: {} },
        },
        include: { items: { include: { sku: true } } },
        take: 50,
      });
      for (const cart of carts) {
        const subjectKey = `cart:${cart.id}`;
        if (!(await couldFire(rule.id, rule.fireOnce, rule.cooldownMinutes, subjectKey))) {
          continue;
        }
        await emitEvent(tenantId, "cart.abandoned", {
          customerOrgId: cart.customerOrgId,
          subjectKey,
          cartId: cart.id,
          cartIdleHours: Math.floor(
            (Date.now() - cart.updatedAt.getTime()) / 3_600_000,
          ),
          skuCodes: cart.items.map((item) => item.sku.skuCode),
        });
      }
    } else {
      const daysCondition = conditions.find(
        (c) => c.field === "days_since_last_order",
      );
      const days = daysCondition ? Number(daysCondition.value) || 60 : 60;
      const cutoff = new Date(Date.now() - days * 86_400_000);
      const organizations = await prisma.customerOrganization.findMany({
        where: { tenantId, status: "ACTIVE" },
        take: 500,
      });
      for (const org of organizations) {
        if (!(await couldFire(rule.id, rule.fireOnce, rule.cooldownMinutes, org.id))) {
          continue;
        }
        const lastOrder = await prisma.order.findFirst({
          where: {
            tenantId,
            customerOrgId: org.id,
            status: { in: [...COUNTED_STATUSES] },
          },
          orderBy: { placedAt: "desc" },
        });
        if (lastOrder && lastOrder.placedAt <= cutoff) {
          await emitEvent(tenantId, "customer.no_purchase", {
            customerOrgId: org.id,
          });
        }
      }
    }
  }
}
