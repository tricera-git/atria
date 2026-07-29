"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { requireTenantStaff } from "@/server/context";
import {
  saveAutomationRule,
  setAutomationRuleActive,
  type RuleAction,
  type RuleCondition,
} from "@/server/automation";

export async function saveRuleAction(input: {
  id?: string;
  name: string;
  trigger: string;
  conditions: RuleCondition[];
  actions: RuleAction[];
  fireOnce: boolean;
  cooldownMinutes: number | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const ctx = await requireTenantStaff("automations:manage");
    await saveAutomationRule(ctx.tenant.id, input, ctx.user.id);
    revalidatePath("/admin/settings/automations");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not save rule.",
    };
  }
}

export async function toggleRuleAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("automations:manage");
  await setAutomationRuleActive(
    ctx.tenant.id,
    String(formData.get("ruleId") ?? ""),
    formData.get("isActive") === "true",
    ctx.user.id,
  );
  revalidatePath("/admin/settings/automations");
}

export async function deleteRuleAction(formData: FormData): Promise<void> {
  const ctx = await requireTenantStaff("automations:manage");
  const ruleId = String(formData.get("ruleId") ?? "");
  await prisma.automationRule.delete({
    where: { id: ruleId, tenantId: ctx.tenant.id },
  });
  await audit({
    tenantId: ctx.tenant.id,
    actorUserId: ctx.user.id,
    action: "automation.rule_deleted",
    entityType: "AutomationRule",
    entityId: ruleId,
  });
  revalidatePath("/admin/settings/automations");
}

// Tenant-level gate for mutating actions (codex §40.4).
export async function setMutatingEnabledAction(
  formData: FormData,
): Promise<void> {
  const ctx = await requireTenantStaff("automations:manage");
  const enabled = formData.get("enabled") === "true";
  await prisma.tenant.update({
    where: { id: ctx.tenant.id },
    data: { automationMutatingEnabled: enabled },
  });
  await audit({
    tenantId: ctx.tenant.id,
    actorUserId: ctx.user.id,
    action: enabled
      ? "automation.mutating_enabled"
      : "automation.mutating_disabled",
    entityType: "Tenant",
    entityId: ctx.tenant.id,
  });
  revalidatePath("/admin/settings/automations");
}
