import { prisma } from "@/lib/prisma";
import { generateToken, hashToken } from "@/lib/crypto";
import { audit } from "@/server/audit";
import { sendMail } from "@/server/mail";
import { emitEvent } from "@/server/events";
import type { CustomerRoleType } from "@/generated/prisma/client";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (configurable later)

// Staff invites a new customer organization (fast-track onboarding, codex §10),
// or a customer admin invites a user into an existing organization (codex §6).
export async function createInvitation(input: {
  tenantId: string;
  email: string;
  invitedById: string;
  customerOrgId?: string;
  newOrgName?: string;
  role?: CustomerRoleType;
  baseUrl: string;
}): Promise<void> {
  const email = input.email.trim().toLowerCase();
  if (!email.includes("@")) throw new Error("A valid email is required.");
  if (!input.customerOrgId && !input.newOrgName?.trim()) {
    throw new Error("An organization is required.");
  }

  const token = generateToken();
  await prisma.$transaction(async (tx) => {
    if (input.customerOrgId) {
      const organization = await tx.customerOrganization.findFirst({
        where: { id: input.customerOrgId, tenantId: input.tenantId },
      });
      if (!organization) throw new Error("Organization not found.");
      const existingUser = await tx.user.findUnique({ where: { email } });
      if (existingUser) {
        const existing = await tx.customerMembership.findUnique({
          where: {
            customerOrgId_userId: {
              customerOrgId: organization.id,
              userId: existingUser.id,
            },
          },
        });
        if (existing) {
          throw new Error("That user is already a member of the organization.");
        }
      }
    }
    const invitation = await tx.invitation.create({
      data: {
        tenantId: input.tenantId,
        email,
        invitedById: input.invitedById,
        customerOrgId: input.customerOrgId ?? null,
        newOrgName: input.newOrgName?.trim() || null,
        role: input.role ?? "OWNER_ADMIN",
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
      },
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.invitedById,
        action: "invitation.created",
        entityType: "Invitation",
        entityId: invitation.id,
        newValue: {
          email,
          organization: input.customerOrgId ?? input.newOrgName ?? null,
          role: input.role ?? "OWNER_ADMIN",
        },
      },
      tx,
    );
  });

  await sendMail({
    to: email,
    subject: "You're invited",
    text: `You've been invited. Accept your invitation (valid 7 days, single use):\n${input.baseUrl}/invite/${token}`,
    tenantId: input.tenantId,
  });
}

export async function getInvitationByToken(tenantId: string, token: string) {
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { organization: true, tenant: true },
  });
  if (
    !invitation ||
    invitation.tenantId !== tenantId ||
    invitation.acceptedAt ||
    invitation.expiresAt < new Date()
  ) {
    return null;
  }
  return invitation;
}

// Accepting an invitation (codex §10): atomically claim the single-use token,
// create/reuse the global identity, create or connect the organization, and
// grant the membership. Invited orgs are ACTIVE (approved for access) but not
// onboardingComplete until required application data is filled in.
export async function acceptInvitation(input: {
  tenantId: string;
  token: string;
  name: string;
  password?: string | null;
  passwordHash?: string | null;
}): Promise<{ userId: string; orgId: string }> {
  const name = input.name.trim();
  if (!name) throw new Error("Your name is required.");

  const result = await prisma.$transaction(async (tx) => {
    const claimed = await tx.invitation.updateMany({
      where: {
        tokenHash: hashToken(input.token),
        tenantId: input.tenantId,
        acceptedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { acceptedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new Error("This invitation is invalid, used, or expired.");
    }
    const invitation = await tx.invitation.findUniqueOrThrow({
      where: { tokenHash: hashToken(input.token) },
    });

    let user = await tx.user.findUnique({
      where: { email: invitation.email },
    });
    if (!user) {
      user = await tx.user.create({
        data: {
          email: invitation.email,
          name,
          passwordHash: input.passwordHash ?? null,
        },
      });
    } else if (!user.passwordHash && input.passwordHash) {
      user = await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: input.passwordHash },
      });
    }

    let orgId = invitation.customerOrgId;
    if (!orgId) {
      const organization = await tx.customerOrganization.create({
        data: {
          tenantId: invitation.tenantId,
          legalName: invitation.newOrgName ?? name,
          status: "ACTIVE",
          onboardingComplete: false,
          approvedAt: new Date(),
        },
      });
      orgId = organization.id;
    }

    const existing = await tx.customerMembership.findUnique({
      where: { customerOrgId_userId: { customerOrgId: orgId, userId: user.id } },
    });
    if (!existing) {
      await tx.customerMembership.create({
        data: { customerOrgId: orgId, userId: user.id, role: invitation.role },
      });
    }

    await audit(
      {
        tenantId: invitation.tenantId,
        actorUserId: user.id,
        action: "invitation.accepted",
        entityType: "Invitation",
        entityId: invitation.id,
        newValue: { orgId, role: invitation.role },
      },
      tx,
    );
    return { userId: user.id, orgId, orgCreated: !invitation.customerOrgId };
  });
  if (result.orgCreated) {
    await emitEvent(input.tenantId, "customer.created", {
      customerOrgId: result.orgId,
      source: "invitation",
    });
  }
  return { userId: result.userId, orgId: result.orgId };
}
