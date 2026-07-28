"use server";

import { redirect } from "next/navigation";
import { getActiveTenant } from "@/server/tenant-context";
import { acceptInvitation } from "@/server/invitations";
import { hashPassword } from "@/server/auth/password";
import { prisma } from "@/lib/prisma";
import {
  createSession,
  revokeOtherSessions,
  setSessionCookie,
} from "@/server/auth/session";
import { requestMeta } from "@/server/customer-context";
import { audit } from "@/server/audit";

export async function acceptInvitationAction(
  formData: FormData,
): Promise<void> {
  const token = String(formData.get("token") ?? "");
  const tenant = await getActiveTenant();
  if (!tenant || tenant.status !== "ACTIVE") {
    redirect("/login?error=invalid");
  }
  const password = String(formData.get("password") ?? "");
  let result: { userId: string; orgId: string };
  try {
    result = await acceptInvitation({
      tenantId: tenant.id,
      token,
      name: String(formData.get("name") ?? ""),
      passwordHash: password ? await hashPassword(password) : null,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Something went wrong.";
    redirect(
      `/invite/${encodeURIComponent(token)}?error=${encodeURIComponent(message)}`,
    );
  }

  // Sign the accepting user in directly — the invitation already proved
  // control of the email inbox.
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: result.userId },
  });
  const meta = await requestMeta();
  const { token: sessionToken, session } = await createSession(user.id, meta);
  await revokeOtherSessions(user.id, session.id, "second_login");
  await audit({
    actorUserId: user.id,
    action: "auth.login",
    entityType: "UserSession",
    entityId: session.id,
    metadata: { method: "invitation" },
  });
  await setSessionCookie(sessionToken);
  redirect("/portal");
}
