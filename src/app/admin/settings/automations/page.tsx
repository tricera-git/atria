import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { Card } from "@/components/ui";
import {
  ACTION_TYPES,
  TRIGGERS,
  type RuleAction,
  type RuleCondition,
} from "@/lib/automation-registry";
import { RuleForm } from "./rule-form";
import { setMutatingEnabledAction, toggleRuleAction, deleteRuleAction } from "./actions";

function triggerLabel(key: string): string {
  return TRIGGERS.find((t) => t.key === key)?.label ?? key;
}

function actionLabel(key: string): string {
  return ACTION_TYPES.find((a) => a.key === key)?.label ?? key;
}

export default async function AutomationsPage() {
  const ctx = await requireTenantStaff("automations:manage");
  const [rules, executions, tenant] = await Promise.all([
    prisma.automationRule.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { executions: true } } },
    }),
    prisma.automationExecution.findMany({
      where: { tenantId: ctx.tenant.id },
      include: { rule: true },
      orderBy: { firedAt: "desc" },
      take: 20,
    }),
    prisma.tenant.findUniqueOrThrow({ where: { id: ctx.tenant.id } }),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Automations</h1>
        <p className="mt-1 text-sm text-slate-600">
          When a trigger fires and every condition matches, the actions run.
          Threshold-style rules fire once per customer when crossed; set a
          cooldown to allow re-firing.
        </p>
      </div>

      <RuleForm mutatingEnabled={tenant.automationMutatingEnabled} />

      <Card title="Rules">
        <ul className="divide-y divide-slate-100">
          {rules.map((rule) => {
            const conditions = (rule.conditions ?? []) as unknown as RuleCondition[];
            const actions = (rule.actions ?? []) as unknown as RuleAction[];
            return (
              <li key={rule.id} className="flex items-start justify-between gap-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-800">
                    {rule.name}
                    {!rule.isActive ? (
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
                        disabled
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">
                    When <span className="font-medium">{triggerLabel(rule.trigger)}</span>
                    {conditions.length > 0 ? (
                      <>
                        {" "}and{" "}
                        {conditions
                          .map((c) => `${c.field} ${c.op} ${c.value}`)
                          .join(" and ")}
                      </>
                    ) : null}
                    {" → "}
                    {actions.map((a) => actionLabel(a.type)).join(", ")}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-400">
                    {rule.fireOnce ? "fires once per customer" : "fires every time"}
                    {rule.cooldownMinutes ? ` · cooldown ${rule.cooldownMinutes}m` : ""}
                    {` · fired ${rule._count.executions} time${rule._count.executions === 1 ? "" : "s"}`}
                  </div>
                </div>
                <div className="flex shrink-0 gap-3 text-xs">
                  <form action={toggleRuleAction}>
                    <input type="hidden" name="ruleId" value={rule.id} />
                    <input
                      type="hidden"
                      name="isActive"
                      value={rule.isActive ? "false" : "true"}
                    />
                    <button className="text-slate-500 underline hover:text-slate-700">
                      {rule.isActive ? "Disable" : "Enable"}
                    </button>
                  </form>
                  <form action={deleteRuleAction}>
                    <input type="hidden" name="ruleId" value={rule.id} />
                    <button className="text-red-500 underline hover:text-red-700">
                      Delete
                    </button>
                  </form>
                </div>
              </li>
            );
          })}
          {rules.length === 0 ? (
            <li className="py-3 text-sm text-slate-500">
              No rules yet — create one above.
            </li>
          ) : null}
        </ul>
      </Card>

      <Card title="Mutating actions">
        <p className="text-sm text-slate-600">
          Actions that change data (change tier, suspend account) are
          higher-risk and run only when deliberately enabled. Executions are
          audited with before/after state and the rule that made the change.
        </p>
        <form action={setMutatingEnabledAction} className="mt-3">
          <input
            type="hidden"
            name="enabled"
            value={tenant.automationMutatingEnabled ? "false" : "true"}
          />
          <button
            className={`rounded-md px-3 py-1.5 text-sm ${
              tenant.automationMutatingEnabled
                ? "border border-red-300 text-red-700 hover:bg-red-50"
                : "border border-slate-300 text-slate-700 hover:bg-slate-100"
            }`}
          >
            {tenant.automationMutatingEnabled
              ? "Disable mutating actions"
              : "Enable mutating actions"}
          </button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          Currently{" "}
          <span className="font-medium">
            {tenant.automationMutatingEnabled ? "enabled" : "disabled"}
          </span>
          .
        </p>
      </Card>

      <Card title="Recent executions">
        <ul className="space-y-1 text-xs">
          {executions.map((execution) => {
            const results = (execution.results ?? []) as unknown as {
              type: string;
              ok: boolean;
              detail: string;
            }[];
            return (
              <li key={execution.id} className="flex justify-between gap-4">
                <span className="min-w-0 truncate">
                  <span className="font-medium">{execution.rule.name}</span>
                  {" — "}
                  {results
                    .map((r) => `${actionLabel(r.type)}: ${r.ok ? r.detail : `✗ ${r.detail}`}`)
                    .join(" · ")}
                </span>
                <span className="shrink-0 text-slate-400">
                  {execution.firedAt.toISOString().replace("T", " ").slice(0, 16)}
                </span>
              </li>
            );
          })}
          {executions.length === 0 ? (
            <li className="text-slate-500">Nothing has fired yet.</li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
