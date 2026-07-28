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

  // ─── Phase B: onboarding form fields (codex §9) ────────────────────────────
  const fieldSeed: {
    key: string;
    label: string;
    type:
      | "SHORT_TEXT"
      | "LONG_TEXT"
      | "EMAIL"
      | "PHONE"
      | "DROPDOWN"
      | "ACKNOWLEDGEMENT";
    required: boolean;
    options?: string[];
    visibleIf?: { field: string; equals: string[] };
    helpText?: string;
    sortOrder: number;
  }[] = [
    {
      key: "legal_business_name",
      label: "Legal business name",
      type: "SHORT_TEXT",
      required: true,
      sortOrder: 10,
    },
    { key: "dba", label: "DBA", type: "SHORT_TEXT", required: false, sortOrder: 20 },
    { key: "ein", label: "EIN", type: "SHORT_TEXT", required: true, sortOrder: 30 },
    {
      key: "business_type",
      label: "Business type",
      type: "DROPDOWN",
      required: true,
      options: ["Medical Practice", "Med Spa", "Wellness Clinic", "Other"],
      sortOrder: 40,
    },
    {
      key: "npi_number",
      label: "NPI number",
      type: "SHORT_TEXT",
      required: true,
      visibleIf: { field: "business_type", equals: ["Medical Practice", "Med Spa"] },
      helpText: "Qualification currently requires an NPI number.",
      sortOrder: 50,
    },
    {
      key: "license_state",
      label: "State of licensure",
      type: "SHORT_TEXT",
      required: true,
      visibleIf: { field: "business_type", equals: ["Medical Practice", "Med Spa"] },
      sortOrder: 60,
    },
    {
      key: "license_good_standing",
      label: "I attest the license is in good standing",
      type: "ACKNOWLEDGEMENT",
      required: true,
      visibleIf: { field: "business_type", equals: ["Medical Practice", "Med Spa"] },
      sortOrder: 70,
    },
    { key: "website", label: "Website", type: "SHORT_TEXT", required: false, sortOrder: 80 },
    {
      key: "estimated_volume",
      label: "Estimated monthly purchasing volume",
      type: "DROPDOWN",
      required: true,
      options: ["Under $1,000", "$1,000–$5,000", "$5,000–$25,000", "$25,000+"],
      sortOrder: 90,
    },
    {
      key: "intended_use",
      label: "Intended use",
      type: "LONG_TEXT",
      required: true,
      sortOrder: 100,
    },
    {
      key: "contact_name",
      label: "Contact name",
      type: "SHORT_TEXT",
      required: true,
      sortOrder: 110,
    },
    {
      key: "contact_phone",
      label: "Contact phone",
      type: "PHONE",
      required: false,
      sortOrder: 120,
    },
  ];
  for (const field of fieldSeed) {
    await prisma.applicationFieldDefinition.upsert({
      where: { tenantId_key: { tenantId: tenant.id, key: field.key } },
      update: {},
      create: {
        tenantId: tenant.id,
        key: field.key,
        label: field.label,
        type: field.type,
        required: field.required,
        options: field.options,
        visibleIf: field.visibleIf,
        helpText: field.helpText,
        sortOrder: field.sortOrder,
      },
    });
  }

  // Terms v1
  const existingTerms = await prisma.termsVersion.findFirst({
    where: { tenantId: tenant.id },
  });
  if (!existingTerms) {
    await prisma.termsVersion.create({
      data: {
        tenantId: tenant.id,
        version: 1,
        content:
          "FYF Medical Wholesale Terms & Conditions (v1)\n\n1. Products are sold exclusively to approved business customers for professional use.\n2. Prices and availability are subject to change; carts reprice at checkout.\n3. These terms may be updated from time to time without renewed acceptance.\n4. All sales are subject to our return and refund policy.",
        isActive: true,
      },
    });
  }

  // ─── Phase B: demo customer org — Pure Aesthetics (codex §77) ─────────────
  let pureAesthetics = await prisma.customerOrganization.findFirst({
    where: { tenantId: tenant.id, legalName: "Pure Aesthetics" },
  });
  if (!pureAesthetics) {
    pureAesthetics = await prisma.customerOrganization.create({
      data: {
        tenantId: tenant.id,
        legalName: "Pure Aesthetics",
        dba: "Pure Aesthetics Med Spa",
        ein: "84-1234567",
        businessType: "Med Spa",
        npi: "1234567890",
        licenseState: "NC",
        website: "https://pureaesthetics.example",
        estimatedVolume: "$5,000–$25,000",
        intendedUse: "Professional aesthetic treatments",
        status: "ACTIVE",
        onboardingComplete: true,
        approvedAt: new Date(),
        locations: {
          create: [
            { name: "Raleigh", address1: "100 Glenwood Ave", city: "Raleigh", state: "NC", postalCode: "27603" },
            { name: "Charlotte", address1: "200 Tryon St", city: "Charlotte", state: "NC", postalCode: "28202" },
            { name: "Wilmington", address1: "300 Front St", city: "Wilmington", state: "NC", postalCode: "28401" },
          ],
        },
      },
    });
  }
  const customerSeed: {
    email: string;
    name: string;
    role: "OWNER_ADMIN" | "PURCHASER";
  }[] = [
    { email: "dan@pureaesthetics.example", name: "Dr. Dan", role: "OWNER_ADMIN" },
    { email: "kerry@pureaesthetics.example", name: "Kerry", role: "PURCHASER" },
  ];
  for (const customer of customerSeed) {
    const user = await upsertUser(customer.email, customer.name);
    await prisma.customerMembership.upsert({
      where: {
        customerOrgId_userId: {
          customerOrgId: pureAesthetics.id,
          userId: user.id,
        },
      },
      update: {},
      create: {
        customerOrgId: pureAesthetics.id,
        userId: user.id,
        role: customer.role,
      },
    });
  }

  // Pending demo application — Revive Med Spa
  const reviveEmail = "owner@revivemedspa.example";
  const existingApplication = await prisma.application.findFirst({
    where: { tenantId: tenant.id, email: reviveEmail },
  });
  if (!existingApplication) {
    const reviveUser = await upsertUser(reviveEmail, "Riley Revive");
    await prisma.application.create({
      data: {
        tenantId: tenant.id,
        email: reviveEmail,
        displayName: "Revive Med Spa",
        applicantUserId: reviveUser.id,
        status: "SUBMITTED",
        data: {
          legal_business_name: "Revive Med Spa",
          ein: "82-7654321",
          business_type: "Med Spa",
          npi_number: "1098765432",
          license_state: "NC",
          license_good_standing: true,
          estimated_volume: "$1,000–$5,000",
          intended_use: "Aesthetic and wellness services",
          contact_name: "Riley Revive",
        },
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
