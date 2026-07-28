// Seed: platform super admin + FYF Medical tenant with default roles and
// staff users. Idempotent — safe to re-run.
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import argon2 from "argon2";
import { ROLE_TEMPLATES } from "../src/lib/permissions";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const DEV_PASSWORD = "Welcome1234!!";

async function upsertUser(email: string, name: string) {
  const passwordHash = await argon2.hash(DEV_PASSWORD, {
    type: argon2.argon2id,
  });
  return prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, name, passwordHash },
  });
}

async function main() {
  // Platform super admin
  const platformAdmin = await upsertUser("cfisk@tricera.io", "Carrington Fisk");
  await prisma.platformMembership.upsert({
    where: { userId: platformAdmin.id },
    update: {},
    create: { userId: platformAdmin.id, role: "SUPER_ADMIN" },
  });

  // FYF Medical tenant
  const tenant = await prisma.tenant.upsert({
    where: { slug: "fyf-medical" },
    update: {},
    create: {
      slug: "fyf-medical",
      name: "FYF Medical",
      branding: {
        create: {
          storefrontName: "FYF Medical",
          supportEmail: "support@fyfmedical.com",
        },
      },
    },
  });

  const roles: Record<string, string> = {};
  for (const template of ROLE_TEMPLATES) {
    const role = await prisma.staffRole.upsert({
      where: { tenantId_name: { tenantId: tenant.id, name: template.name } },
      update: { permissions: template.permissions },
      create: {
        tenantId: tenant.id,
        name: template.name,
        description: template.description,
        permissions: template.permissions,
        isSystem: true,
      },
    });
    roles[template.name] = role.id;
  }

  const staffSeed: { email: string; name: string; role: string }[] = [
    { email: "admin@fyfmedical.com", name: "FYF Admin", role: "Super Admin" },
    { email: "ops@fyfmedical.com", name: "Olivia Ops", role: "Operations" },
    { email: "sarah@fyfmedical.com", name: "Sarah Sales", role: "Sales" },
    {
      email: "accounting@fyfmedical.com",
      name: "Aaron Books",
      role: "Accounting",
    },
  ];
  for (const staff of staffSeed) {
    const user = await upsertUser(staff.email, staff.name);
    await prisma.tenantStaffMembership.upsert({
      where: {
        tenantId_userId: { tenantId: tenant.id, userId: user.id },
      },
      update: {},
      create: {
        tenantId: tenant.id,
        userId: user.id,
        roleId: roles[staff.role],
      },
    });
  }

  await prisma.auditLog.create({
    data: {
      actorType: "SYSTEM",
      action: "seed.applied",
      entityType: "Tenant",
      entityId: tenant.id,
      metadata: { note: "Development seed data applied" },
    },
  });

  console.log("Seeded. All dev accounts use password:", DEV_PASSWORD);
  console.log("Platform admin: cfisk@tricera.io → http://localhost:3000/platform");
  console.log(
    "Tenant admin:   admin@fyfmedical.com → http://fyf-medical.localhost:3000/admin",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
