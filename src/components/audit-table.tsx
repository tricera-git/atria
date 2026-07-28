import { tableClass, tdClass, thClass } from "@/components/ui";
import type { AuditLog, User } from "@/generated/prisma/client";

export function AuditTable({
  entries,
}: {
  entries: (AuditLog & { actor: User | null })[];
}) {
  return (
    <table className={tableClass}>
      <thead>
        <tr>
          <th className={thClass}>When</th>
          <th className={thClass}>Actor</th>
          <th className={thClass}>Action</th>
          <th className={thClass}>Entity</th>
          <th className={thClass}>Change</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr key={entry.id}>
            <td className={`${tdClass} whitespace-nowrap text-slate-500`}>
              {entry.createdAt.toISOString().replace("T", " ").slice(0, 19)}
            </td>
            <td className={tdClass}>
              {entry.actor?.email ?? entry.actorType.toLowerCase()}
            </td>
            <td className={tdClass}>
              <code className="text-xs">{entry.action}</code>
            </td>
            <td className={tdClass}>
              {entry.entityType}
              {entry.entityId ? (
                <span className="text-xs text-slate-400"> {entry.entityId}</span>
              ) : null}
            </td>
            <td className={`${tdClass} max-w-md`}>
              {entry.oldValue !== null || entry.newValue !== null ? (
                <pre className="whitespace-pre-wrap break-all text-xs text-slate-600">
                  {entry.oldValue !== null
                    ? `- ${JSON.stringify(entry.oldValue)}\n`
                    : ""}
                  {entry.newValue !== null
                    ? `+ ${JSON.stringify(entry.newValue)}`
                    : ""}
                </pre>
              ) : (
                "—"
              )}
            </td>
          </tr>
        ))}
        {entries.length === 0 ? (
          <tr>
            <td className={`${tdClass} text-slate-500`} colSpan={5}>
              No audit events.
            </td>
          </tr>
        ) : null}
      </tbody>
    </table>
  );
}
