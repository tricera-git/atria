"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { parseCsvRecords } from "@/lib/csv";
import { requireTenantStaff } from "@/server/context";
import { createInvitation } from "@/server/invitations";
import type { CustomerRoleType } from "@/generated/prisma/client";

const ROLES = new Set([
  "OWNER_ADMIN",
  "PURCHASER",
  "FINANCE",
  "VIEW_ONLY",
  "LOCATION_MANAGER",
]);

export interface BulkInviteRowResult {
  line: number;
  email: string;
  organization: string;
  ok: boolean;
  detail: string;
}

export interface BulkInviteResult {
  ok: boolean;
  error?: string;
  sent: number;
  failed: number;
  rows: BulkInviteRowResult[];
}

// Sends one invitation per CSV row. Rows are independent: a bad row is
// reported and skipped, the rest still go out. If the organization column
// matches an existing customer (by legal name, case-insensitive) the user is
// invited into it; otherwise a new organization is created on acceptance.
export async function bulkInviteAction(
  formData: FormData,
): Promise<BulkInviteResult> {
  try {
    const ctx = await requireTenantStaff("customers:manage");
    const file = formData.get("file");
    const pasted = String(formData.get("pasted") ?? "");
    const text =
      file instanceof File && file.size > 0 ? await file.text() : pasted;
    if (!text.trim()) {
      return {
        ok: false,
        error: "Upload a CSV file or paste CSV rows first.",
        sent: 0,
        failed: 0,
        rows: [],
      };
    }

    const { headers: cols, records } = parseCsvRecords(text);
    if (!cols.includes("email") || !cols.includes("organization")) {
      return {
        ok: false,
        error:
          'The CSV needs an "email" and an "organization" column (download the template for the exact format).',
        sent: 0,
        failed: 0,
        rows: [],
      };
    }
    if (records.length === 0) {
      return { ok: false, error: "No data rows found.", sent: 0, failed: 0, rows: [] };
    }
    if (records.length > 500) {
      return {
        ok: false,
        error: "Limit uploads to 500 invitations at a time.",
        sent: 0,
        failed: 0,
        rows: [],
      };
    }

    const headerStore = await headers();
    const host = headerStore.get("host") ?? "localhost:3000";
    const protocol = process.env.NODE_ENV === "production" ? "https" : "http";
    const baseUrl = `${protocol}://${host}`;

    const organizations = await prisma.customerOrganization.findMany({
      where: { tenantId: ctx.tenant.id },
      select: { id: true, legalName: true },
    });
    const orgByName = new Map(
      organizations.map((org) => [org.legalName.trim().toLowerCase(), org.id]),
    );

    const rows: BulkInviteRowResult[] = [];
    for (const record of records) {
      const email = record.values.email;
      const organization = record.values.organization;
      const roleRaw = (record.values.role || "OWNER_ADMIN")
        .toUpperCase()
        .replace(/[\s-]+/g, "_");
      const base = { line: record.line, email, organization };
      try {
        if (!ROLES.has(roleRaw)) {
          throw new Error(
            `Unknown role "${record.values.role}" — use one of ${[...ROLES].join(", ")}.`,
          );
        }
        if (!organization.trim()) {
          throw new Error("Organization is required.");
        }
        const existingOrgId = orgByName.get(organization.trim().toLowerCase());
        await createInvitation({
          tenantId: ctx.tenant.id,
          email,
          invitedById: ctx.user.id,
          customerOrgId: existingOrgId,
          newOrgName: existingOrgId ? undefined : organization,
          role: roleRaw as CustomerRoleType,
          baseUrl,
        });
        rows.push({
          ...base,
          ok: true,
          detail: existingOrgId
            ? "Invited into existing organization"
            : "Invited — organization will be created on acceptance",
        });
      } catch (error) {
        rows.push({
          ...base,
          ok: false,
          detail: error instanceof Error ? error.message : "Failed.",
        });
      }
    }

    revalidatePath("/admin/customers");
    return {
      ok: true,
      sent: rows.filter((row) => row.ok).length,
      failed: rows.filter((row) => !row.ok).length,
      rows,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Upload failed.",
      sent: 0,
      failed: 0,
      rows: [],
    };
  }
}
