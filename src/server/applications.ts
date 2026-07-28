import { prisma } from "@/lib/prisma";
import { validateSubmission } from "@/lib/application-fields";
import { audit } from "@/server/audit";
import { sendMail } from "@/server/mail";
import { emitEvent } from "@/server/events";
import { Prisma } from "@/generated/prisma/client";
import type {
  Application,
  ApplicationFieldType,
} from "@/generated/prisma/client";

// Maps well-known default field keys onto CustomerOrganization columns at
// approval time. Custom fields stay in the application's JSON data.
const ORG_FIELD_MAP: Record<string, string> = {
  legal_business_name: "legalName",
  dba: "dba",
  ein: "ein",
  business_type: "businessType",
  npi_number: "npi",
  license_state: "licenseState",
  website: "website",
  estimated_volume: "estimatedVolume",
  intended_use: "intendedUse",
};

export async function activeFieldDefinitions(tenantId: string) {
  return prisma.applicationFieldDefinition.findMany({
    where: { tenantId, isActive: true },
    orderBy: { sortOrder: "asc" },
  });
}

export class SubmissionError extends Error {
  constructor(public errors: string[]) {
    super(errors.join(" "));
    this.name = "SubmissionError";
  }
}

// Public submission from /apply. Creates (or reuses) the applicant's global
// identity so they can sign in with a magic link to follow their application.
export async function submitApplication(
  tenantId: string,
  email: string,
  values: Record<string, unknown>,
): Promise<Application> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail.includes("@")) {
    throw new SubmissionError(["A valid email address is required."]);
  }
  const fields = await activeFieldDefinitions(tenantId);
  const { data, errors } = validateSubmission(fields, values);
  if (errors.length) throw new SubmissionError(errors);

  const displayName =
    String(data["legal_business_name"] ?? "").trim() || normalizedEmail;

  const application = await prisma.$transaction(async (tx) => {
    let user = await tx.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      user = await tx.user.create({
        data: {
          email: normalizedEmail,
          name: String(data["contact_name"] ?? displayName),
        },
      });
    }
    const created = await tx.application.create({
      data: {
        tenantId,
        email: normalizedEmail,
        displayName,
        applicantUserId: user.id,
        data: data as Prisma.InputJsonValue,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId: user.id,
        action: "application.submitted",
        entityType: "Application",
        entityId: created.id,
        newValue: { displayName, email: normalizedEmail },
      },
      tx,
    );
    return created;
  });

  await sendMail({
    to: normalizedEmail,
    subject: "Application received",
    text: `We received your application for ${displayName}. We'll email you when it has been reviewed. You can sign in any time with an email sign-in link to check status or respond to questions.`,
    tenantId,
  });
  await emitEvent(tenantId, "application.submitted", {
    applicationId: application.id,
    displayName,
    email: normalizedEmail,
  });
  return application;
}

export class ApprovalConflictError extends Error {
  constructor(public decidedByName: string, public decision: string) {
    super(`This application was already ${decision} by ${decidedByName}.`);
    this.name = "ApprovalConflictError";
  }
}

async function loadOpenApplication(
  tx: Prisma.TransactionClient,
  tenantId: string,
  applicationId: string,
  nextStatus: "APPROVED" | "DECLINED",
) {
  // Optimistic concurrency (codex §9.2): claim the open application; if it was
  // already decided, surface who decided it.
  const claimed = await tx.application.updateMany({
    where: {
      id: applicationId,
      tenantId,
      status: { in: ["SUBMITTED", "UNDER_REVIEW", "INFO_REQUESTED"] },
    },
    data: { status: nextStatus, decidedAt: new Date() },
  });
  if (claimed.count === 0) {
    const existing = await tx.application.findFirst({
      where: { id: applicationId, tenantId },
      include: { decidedBy: true },
    });
    if (!existing) throw new Error("Application not found.");
    throw new ApprovalConflictError(
      existing.decidedBy?.name ?? "another approver",
      existing.status === "DECLINED" ? "declined" : "approved",
    );
  }
  const application = await tx.application.findFirstOrThrow({
    where: { id: applicationId, tenantId },
  });
  return application;
}

// Approval creates the customer organization, maps default fields onto org
// columns, and grants the applicant an Owner/Admin membership — one
// transaction, audited (codex §9, §80 item 13).
export async function approveApplication(
  tenantId: string,
  applicationId: string,
  actorUserId: string,
): Promise<{ orgId: string }> {
  const result = await prisma.$transaction(async (tx) => {
    const application = await loadOpenApplication(
      tx,
      tenantId,
      applicationId,
      "APPROVED",
    );
    const data = (application.data ?? {}) as Record<string, unknown>;
    const orgColumns: Record<string, string> = {};
    for (const [fieldKey, column] of Object.entries(ORG_FIELD_MAP)) {
      const value = data[fieldKey];
      if (typeof value === "string" && value.trim()) {
        orgColumns[column] = value.trim();
      }
    }

    let user = await tx.user.findUnique({
      where: { email: application.email },
    });
    if (!user) {
      user = await tx.user.create({
        data: { email: application.email, name: application.displayName },
      });
    }

    const organization = await tx.customerOrganization.create({
      data: {
        tenantId,
        legalName: orgColumns.legalName ?? application.displayName,
        dba: orgColumns.dba,
        ein: orgColumns.ein,
        businessType: orgColumns.businessType,
        npi: orgColumns.npi,
        licenseState: orgColumns.licenseState,
        website: orgColumns.website,
        estimatedVolume: orgColumns.estimatedVolume,
        intendedUse: orgColumns.intendedUse,
        status: "ACTIVE",
        onboardingComplete: true,
        applicationId: application.id,
        approvedAt: new Date(),
        memberships: {
          create: { userId: user.id, role: "OWNER_ADMIN" },
        },
      },
    });
    await tx.application.update({
      where: { id: application.id },
      data: { decidedById: actorUserId, customerOrgId: organization.id },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "application.approved",
        entityType: "Application",
        entityId: application.id,
        newValue: { organizationId: organization.id, email: application.email },
      },
      tx,
    );
    return { orgId: organization.id, email: application.email };
  });

  await sendMail({
    to: result.email,
    subject: "Your application has been approved",
    text: "Your account has been approved. Sign in with your email using a sign-in link to get started.",
    tenantId,
  });
  await emitEvent(tenantId, "customer.created", {
    customerOrgId: result.orgId,
    source: "application",
  });
  await emitEvent(tenantId, "customer.approved", {
    customerOrgId: result.orgId,
    applicationId,
  });
  await emitEvent(tenantId, "application.approved", {
    applicationId,
    customerOrgId: result.orgId,
  });
  return { orgId: result.orgId };
}

export async function declineApplication(
  tenantId: string,
  applicationId: string,
  reason: string,
  actorUserId: string,
): Promise<void> {
  const email = await prisma.$transaction(async (tx) => {
    const application = await loadOpenApplication(
      tx,
      tenantId,
      applicationId,
      "DECLINED",
    );
    await tx.application.update({
      where: { id: application.id },
      data: { decidedById: actorUserId, declineReason: reason.trim() || null },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "application.declined",
        entityType: "Application",
        entityId: application.id,
        newValue: { reason: reason.trim() || null },
      },
      tx,
    );
    return application.email;
  });
  await sendMail({
    to: email,
    subject: "Your application status",
    text: "We're sorry — your application was not approved at this time.",
    tenantId,
  });
  await emitEvent(tenantId, "application.declined", { applicationId });
}

// Staff asks for more information; applicant is emailed and can respond after
// signing in with a magic link.
export async function requestApplicationInfo(
  tenantId: string,
  applicationId: string,
  message: string,
  actorUserId: string,
): Promise<void> {
  const body = message.trim();
  if (!body) throw new Error("A message is required.");
  const email = await prisma.$transaction(async (tx) => {
    const application = await tx.application.findFirst({
      where: {
        id: applicationId,
        tenantId,
        status: { in: ["SUBMITTED", "UNDER_REVIEW", "INFO_REQUESTED"] },
      },
    });
    if (!application) throw new Error("Application is not open for review.");
    await tx.application.update({
      where: { id: application.id },
      data: { status: "INFO_REQUESTED" },
    });
    await tx.applicationMessage.create({
      data: {
        applicationId: application.id,
        authorUserId: actorUserId,
        isStaff: true,
        body,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "application.info_requested",
        entityType: "Application",
        entityId: application.id,
      },
      tx,
    );
    return application.email;
  });
  await sendMail({
    to: email,
    subject: "Your application needs more information",
    text: `We need a bit more information to process your application:\n\n${body}\n\nSign in with an email sign-in link to respond.`,
    tenantId,
  });
}

// Applicant replies from the portal.
export async function respondToApplication(
  tenantId: string,
  applicationId: string,
  userId: string,
  message: string,
): Promise<void> {
  const body = message.trim();
  if (!body) throw new Error("A message is required.");
  await prisma.$transaction(async (tx) => {
    const application = await tx.application.findFirst({
      where: { id: applicationId, tenantId, applicantUserId: userId },
    });
    if (!application) throw new Error("Application not found.");
    await tx.applicationMessage.create({
      data: {
        applicationId: application.id,
        authorUserId: userId,
        isStaff: false,
        body,
      },
    });
    if (application.status === "INFO_REQUESTED") {
      await tx.application.update({
        where: { id: application.id },
        data: { status: "UNDER_REVIEW" },
      });
    }
  });
}

// ─── Form builder (staff) ────────────────────────────────────────────────────

export interface FieldInput {
  key: string;
  label: string;
  type: ApplicationFieldType;
  required: boolean;
  options?: string[];
  visibleIfField?: string;
  visibleIfValues?: string[];
  helpText?: string;
  sortOrder: number;
}

const KEY_PATTERN = /^[a-z][a-z0-9_]{1,63}$/;

export async function upsertFieldDefinition(
  tenantId: string,
  input: FieldInput,
  actorUserId: string,
): Promise<void> {
  if (!KEY_PATTERN.test(input.key)) {
    throw new Error(
      "Field key must be snake_case letters/numbers, starting with a letter.",
    );
  }
  if (!input.label.trim()) throw new Error("Label is required.");
  const visibleIf =
    input.visibleIfField && input.visibleIfValues?.length
      ? { field: input.visibleIfField, equals: input.visibleIfValues }
      : undefined;
  await prisma.$transaction(async (tx) => {
    const existing = await tx.applicationFieldDefinition.findUnique({
      where: { tenantId_key: { tenantId, key: input.key } },
    });
    const data = {
      label: input.label.trim(),
      type: input.type,
      required: input.required,
      // DbNull rather than undefined: an update must be able to CLEAR
      // previously-set options or a visibility condition.
      options: input.options?.length ? input.options : Prisma.DbNull,
      visibleIf: visibleIf ?? Prisma.DbNull,
      helpText: input.helpText?.trim() || null,
      sortOrder: input.sortOrder,
    };
    if (existing) {
      await tx.applicationFieldDefinition.update({
        where: { id: existing.id },
        data,
      });
    } else {
      await tx.applicationFieldDefinition.create({
        data: { tenantId, key: input.key, ...data },
      });
    }
    await audit(
      {
        tenantId,
        actorUserId,
        action: existing ? "onboarding.field_updated" : "onboarding.field_created",
        entityType: "ApplicationFieldDefinition",
        entityId: input.key,
        newValue: {
          ...data,
          options: input.options ?? null,
          visibleIf: visibleIf ?? null,
        },
      },
      tx,
    );
  });
}

// Persists the visual form-builder layout: field order and 12-grid widths.
export async function saveFieldLayout(
  tenantId: string,
  layout: { key: string; sortOrder: number; span: number }[],
  actorUserId: string,
): Promise<void> {
  const SPANS = new Set([3, 4, 6, 8, 9, 12]);
  await prisma.$transaction(async (tx) => {
    for (const entry of layout) {
      if (!SPANS.has(entry.span)) {
        throw new Error("Invalid field width.");
      }
      await tx.applicationFieldDefinition.updateMany({
        where: { tenantId, key: entry.key },
        data: { sortOrder: entry.sortOrder, span: entry.span },
      });
    }
    await audit(
      {
        tenantId,
        actorUserId,
        action: "onboarding.layout_updated",
        entityType: "ApplicationFieldDefinition",
        newValue: {
          order: layout.map((entry) => `${entry.key}:${entry.span}`),
        },
      },
      tx,
    );
  });
}

export async function setFieldActive(
  tenantId: string,
  key: string,
  isActive: boolean,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const field = await tx.applicationFieldDefinition.findUnique({
      where: { tenantId_key: { tenantId, key } },
    });
    if (!field) throw new Error("Field not found.");
    await tx.applicationFieldDefinition.update({
      where: { id: field.id },
      data: { isActive },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: isActive ? "onboarding.field_enabled" : "onboarding.field_disabled",
        entityType: "ApplicationFieldDefinition",
        entityId: key,
      },
      tx,
    );
  });
}
