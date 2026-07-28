import { requireTenantStaff } from "@/server/context";
import { toCsv } from "@/lib/csv";

export async function GET() {
  await requireTenantStaff("customers:manage");
  const csv = toCsv([
    ["email", "organization", "role"],
    ["owner@newclinic.example", "New Clinic LLC", "OWNER_ADMIN"],
    ["buyer@existingcustomer.example", "Pure Aesthetics LLC", "PURCHASER"],
  ]);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="invitation-template.csv"',
    },
  });
}
