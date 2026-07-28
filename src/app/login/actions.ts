"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { loginWithPassword, requestMagicLink } from "@/server/auth/login";
import {
  clearSessionCookie,
  getCurrentSession,
  revokeSession,
  setSessionCookie,
  type RequestMeta,
} from "@/server/auth/session";
import { getActiveTenant } from "@/server/tenant-context";
import { audit } from "@/server/audit";

async function requestMeta(): Promise<RequestMeta> {
  const headerStore = await headers();
  return {
    ipAddress:
      headerStore.get("x-forwarded-for")?.split(",")[0].trim() ?? null,
    userAgent: headerStore.get("user-agent"),
  };
}

// Post-login destination: staff of the current host's tenant land on /admin,
// customers of the tenant land on /portal, platform members on /platform.
export async function destinationForUser(userId: string): Promise<string> {
  const tenant = await getActiveTenant();
  if (tenant) {
    const staff = await prisma.tenantStaffMembership.findUnique({
      where: { tenantId_userId: { tenantId: tenant.id, userId } },
    });
    if (staff?.status === "ACTIVE") return "/admin";
    const customer = await prisma.customerMembership.findFirst({
      where: {
        userId,
        status: "ACTIVE",
        organization: { tenantId: tenant.id },
      },
    });
    if (customer) return "/portal";
  }
  const platform = await prisma.platformMembership.findUnique({
    where: { userId },
  });
  if (platform) return "/platform";
  return "/?error=no_access";
}

export async function passwordLoginAction(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const result = await loginWithPassword(email, password, await requestMeta());
  if (!result.ok) {
    redirect("/login?error=invalid");
  }
  await setSessionCookie(result.token);
  redirect(await destinationForUser(result.user.id));
}

export async function magicLinkAction(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "");
  const headerStore = await headers();
  const host = headerStore.get("host") ?? "localhost:3000";
  const protocol = process.env.NODE_ENV === "production" ? "https" : "http";
  await requestMagicLink(email, `${protocol}://${host}`);
  redirect("/login?sent=1");
}

export async function logoutAction(): Promise<void> {
  const auth = await getCurrentSession();
  if (auth) {
    await revokeSession(auth.session.id, "logout");
    await audit({
      actorUserId: auth.user.id,
      action: "auth.logout",
      entityType: "UserSession",
      entityId: auth.session.id,
    });
  }
  await clearSessionCookie();
  redirect("/login");
}
