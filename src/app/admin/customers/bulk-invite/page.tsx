import Link from "next/link";
import { requireTenantStaff } from "@/server/context";
import { Card } from "@/components/ui";
import { BulkInviteForm } from "./bulk-invite-form";

export default async function BulkInvitePage() {
  await requireTenantStaff("customers:manage");

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Bulk customer invitations</h1>
        <p className="mt-1 text-sm text-slate-600">
          Upload a CSV to send many invitations at once. Columns:{" "}
          <code>email</code>, <code>organization</code>, and optional{" "}
          <code>role</code> (OWNER_ADMIN, PURCHASER, FINANCE, VIEW_ONLY,
          LOCATION_MANAGER — defaults to OWNER_ADMIN). If the organization name
          matches an existing customer the person is invited into it; otherwise
          a new organization is created when they accept.
        </p>
        <p className="mt-2 text-sm">
          <a
            href="/admin/customers/bulk-invite/template"
            className="underline"
            download
          >
            Download the CSV template
          </a>
          <span className="mx-2 text-slate-300">·</span>
          <Link href="/admin/customers" className="underline">
            Back to customers
          </Link>
        </p>
      </div>

      <Card>
        <BulkInviteForm />
      </Card>
    </div>
  );
}
