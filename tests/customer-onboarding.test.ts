// Phase B tests: application approval (org + owner membership creation),
// double-approval conflict, invitation single-use and tenant scoping, and
// customer permission templates.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import {
  ApprovalConflictError,
  approveApplication,
  submitApplication,
} from "@/server/applications";
import {
  acceptInvitation,
  createInvitation,
  getInvitationByToken,
} from "@/server/invitations";
import { generateToken, hashToken } from "@/lib/crypto";
import { resolveCustomerPermissions } from "@/lib/customer-permissions";

const RUN = `pb${Date.now()}`;
let tenantAId: string;
let tenantBId: string;
let actorId: string;

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-staff@test.local`, name: "Staff Actor" },
  });
  actorId = actor.id;
  tenantAId = (
    await createTenant({ name: "PB A", slug: `${RUN}-a`, actorUserId: actorId })
  ).id;
  tenantBId = (
    await createTenant({ name: "PB B", slug: `${RUN}-b`, actorUserId: actorId })
  ).id;
  await prisma.applicationFieldDefinition.createMany({
    data: [
      {
        tenantId: tenantAId,
        key: "legal_business_name",
        label: "Legal business name",
        type: "SHORT_TEXT",
        required: true,
        sortOrder: 1,
      },
      {
        tenantId: tenantAId,
        key: "npi_number",
        label: "NPI",
        type: "SHORT_TEXT",
        required: true,
        visibleIf: { field: "business_type", equals: ["Medical Practice"] },
        sortOrder: 2,
      },
      {
        tenantId: tenantAId,
        key: "business_type",
        label: "Business type",
        type: "DROPDOWN",
        options: ["Medical Practice", "Other"],
        required: true,
        sortOrder: 3,
      },
    ],
  });
});

afterAll(async () => {
  await prisma.tenant.deleteMany({
    where: { id: { in: [tenantAId, tenantBId] } },
  });
  await prisma.user.deleteMany({ where: { email: { contains: RUN } } });
  await prisma.$disconnect();
});

describe("application workflow", () => {
  it("conditionally hidden required fields do not block submission", async () => {
    const application = await submitApplication(
      tenantAId,
      `${RUN}-other@test.local`,
      {
        legal_business_name: "Other Biz",
        business_type: "Other",
        // npi_number omitted — hidden because business_type != Medical Practice
      },
    );
    expect(application.status).toBe("SUBMITTED");
  });

  it("visible required fields are enforced", async () => {
    await expect(
      submitApplication(tenantAId, `${RUN}-medical@test.local`, {
        legal_business_name: "Med Practice",
        business_type: "Medical Practice",
      }),
    ).rejects.toThrow(/NPI is required/);
  });

  it("approval creates the org and grants the applicant Owner/Admin", async () => {
    const application = await submitApplication(
      tenantAId,
      `${RUN}-approve@test.local`,
      {
        legal_business_name: "Approve Me LLC",
        business_type: "Other",
      },
    );
    const { orgId } = await approveApplication(
      tenantAId,
      application.id,
      actorId,
    );
    const org = await prisma.customerOrganization.findUniqueOrThrow({
      where: { id: orgId },
      include: { memberships: { include: { user: true } } },
    });
    expect(org.tenantId).toBe(tenantAId);
    expect(org.legalName).toBe("Approve Me LLC");
    expect(org.status).toBe("ACTIVE");
    expect(org.memberships).toHaveLength(1);
    expect(org.memberships[0].role).toBe("OWNER_ADMIN");
    expect(org.memberships[0].user.email).toBe(`${RUN}-approve@test.local`);
  });

  it("a second approval attempt reports who already decided", async () => {
    const application = await submitApplication(
      tenantAId,
      `${RUN}-conflict@test.local`,
      { legal_business_name: "Conflict Co", business_type: "Other" },
    );
    await approveApplication(tenantAId, application.id, actorId);
    await expect(
      approveApplication(tenantAId, application.id, actorId),
    ).rejects.toThrow(ApprovalConflictError);
    await expect(
      approveApplication(tenantAId, application.id, actorId),
    ).rejects.toThrow(/already approved by Staff Actor/);
  });

  it("applications cannot be approved across tenants", async () => {
    const application = await submitApplication(
      tenantAId,
      `${RUN}-cross@test.local`,
      { legal_business_name: "Cross Co", business_type: "Other" },
    );
    await expect(
      approveApplication(tenantBId, application.id, actorId),
    ).rejects.toThrow(/not found/i);
  });
});

describe("invitations", () => {
  it("are single-use", async () => {
    await createInvitation({
      tenantId: tenantAId,
      email: `${RUN}-invitee@test.local`,
      invitedById: actorId,
      newOrgName: "Invited Org",
      baseUrl: "http://test.localhost",
    });
    const invitation = await prisma.invitation.findFirstOrThrow({
      where: { tenantId: tenantAId, email: `${RUN}-invitee@test.local` },
    });
    // Reconstruct a raw token scenario: replace the hash with a known token
    const rawToken = generateToken();
    await prisma.invitation.update({
      where: { id: invitation.id },
      data: { tokenHash: hashToken(rawToken) },
    });

    const first = await acceptInvitation({
      tenantId: tenantAId,
      token: rawToken,
      name: "Invitee One",
    });
    expect(first.orgId).toBeTruthy();
    await expect(
      acceptInvitation({
        tenantId: tenantAId,
        token: rawToken,
        name: "Invitee Again",
      }),
    ).rejects.toThrow(/invalid, used, or expired/);
  });

  it("tokens are tenant-scoped", async () => {
    await createInvitation({
      tenantId: tenantAId,
      email: `${RUN}-scoped@test.local`,
      invitedById: actorId,
      newOrgName: "Scoped Org",
      baseUrl: "http://test.localhost",
    });
    const invitation = await prisma.invitation.findFirstOrThrow({
      where: { tenantId: tenantAId, email: `${RUN}-scoped@test.local` },
    });
    const rawToken = generateToken();
    await prisma.invitation.update({
      where: { id: invitation.id },
      data: { tokenHash: hashToken(rawToken) },
    });
    expect(await getInvitationByToken(tenantBId, rawToken)).toBeNull();
    await expect(
      acceptInvitation({
        tenantId: tenantBId,
        token: rawToken,
        name: "Wrong Tenant",
      }),
    ).rejects.toThrow(/invalid, used, or expired/);
  });

  it("invited orgs are active but not onboarding-complete", async () => {
    const invitedOrg = await prisma.customerOrganization.findFirstOrThrow({
      where: { tenantId: tenantAId, legalName: "Invited Org" },
    });
    expect(invitedOrg.status).toBe("ACTIVE");
    expect(invitedOrg.onboardingComplete).toBe(false);
  });
});

describe("customer permissions", () => {
  it("owner template has every permission; purchaser cannot manage users", () => {
    const owner = resolveCustomerPermissions("OWNER_ADMIN");
    const purchaser = resolveCustomerPermissions("PURCHASER");
    expect(owner.has("users:manage")).toBe(true);
    expect(purchaser.has("users:manage")).toBe(false);
    expect(purchaser.has("orders:place")).toBe(true);
  });

  it("revokes beat role templates and grants", () => {
    const restricted = resolveCustomerPermissions(
      "OWNER_ADMIN",
      [],
      ["payment_methods:manage"],
    );
    expect(restricted.has("payment_methods:manage")).toBe(false);
    expect(restricted.has("users:manage")).toBe(true);
  });
});
