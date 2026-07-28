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

  // ─── Phase C: catalog (codex §77) ─────────────────────────────────────────
  async function upsertFamily(input: {
    name: string;
    slug: string;
    description: string;
    tags: string[];
    synonyms: string[];
    ingredients: string[];
    skus: {
      name: string;
      skuCode: string;
      variantLabel: string;
      strength?: string;
      vialSize?: string;
      basePrice: string;
      quantityOnHand: number;
    }[];
  }) {
    const family = await prisma.productFamily.upsert({
      where: { tenantId_slug: { tenantId: tenant.id, slug: input.slug } },
      update: {},
      create: {
        tenantId: tenant.id,
        name: input.name,
        slug: input.slug,
        description: input.description,
      },
    });
    for (const tagName of input.tags) {
      const tag = await prisma.productTag.upsert({
        where: { tenantId_name: { tenantId: tenant.id, name: tagName } },
        update: {},
        create: { tenantId: tenant.id, name: tagName },
      });
      await prisma.productTagAssignment.upsert({
        where: { tagId_familyId: { tagId: tag.id, familyId: family.id } },
        update: {},
        create: { tagId: tag.id, familyId: family.id },
      });
    }
    for (const ingredientName of input.ingredients) {
      const ingredient = await prisma.ingredient.upsert({
        where: { tenantId_name: { tenantId: tenant.id, name: ingredientName } },
        update: {},
        create: { tenantId: tenant.id, name: ingredientName },
      });
      await prisma.productIngredient.upsert({
        where: {
          ingredientId_familyId: {
            ingredientId: ingredient.id,
            familyId: family.id,
          },
        },
        update: {},
        create: { ingredientId: ingredient.id, familyId: family.id },
      });
    }
    const existingSynonyms = await prisma.productSynonym.findMany({
      where: { familyId: family.id },
    });
    for (const term of input.synonyms) {
      if (!existingSynonyms.some((s) => s.term === term)) {
        await prisma.productSynonym.create({
          data: { tenantId: tenant.id, familyId: family.id, term },
        });
      }
    }
    const skuIds: Record<string, string> = {};
    for (const skuInput of input.skus) {
      const sku = await prisma.productSKU.upsert({
        where: {
          tenantId_skuCode: { tenantId: tenant.id, skuCode: skuInput.skuCode },
        },
        update: {},
        create: {
          tenantId: tenant.id,
          familyId: family.id,
          name: skuInput.name,
          skuCode: skuInput.skuCode,
          variantLabel: skuInput.variantLabel,
          strength: skuInput.strength,
          vialSize: skuInput.vialSize,
          basePrice: skuInput.basePrice,
          quantityOnHand: skuInput.quantityOnHand,
        },
      });
      skuIds[skuInput.skuCode] = sku.id;
    }
    return { family, skuIds };
  }

  const bpc = await upsertFamily({
    name: "BPC-157",
    slug: "bpc-157",
    description:
      "Body Protection Compound peptide. Lyophilized, research and professional use.",
    tags: ["BPC157"],
    synonyms: ["BPC157", "BPC 157", "Body Protection Compound"],
    ingredients: ["BPC-157"],
    skus: [
      { name: "BPC-157 5mg", skuCode: "BPC157-5MG", variantLabel: "5mg", strength: "5mg", vialSize: "3ml", basePrice: "45.00", quantityOnHand: 120 },
      { name: "BPC-157 10mg", skuCode: "BPC157-10MG", variantLabel: "10mg", strength: "10mg", vialSize: "3ml", basePrice: "80.00", quantityOnHand: 80 },
      { name: "BPC-157 20mg", skuCode: "BPC157-20MG", variantLabel: "20mg", strength: "20mg", vialSize: "5ml", basePrice: "140.00", quantityOnHand: 35 },
    ],
  });

  const tb = await upsertFamily({
    name: "TB-500",
    slug: "tb-500",
    description: "Thymosin Beta-4 fragment peptide for professional use.",
    tags: ["TB500"],
    synonyms: ["TB500", "Thymosin Beta-4", "Thymosin"],
    ingredients: ["TB-500"],
    skus: [
      { name: "TB-500 5mg", skuCode: "TB500-5MG", variantLabel: "5mg", strength: "5mg", vialSize: "3ml", basePrice: "60.00", quantityOnHand: 90 },
      { name: "TB-500 10mg", skuCode: "TB500-10MG", variantLabel: "10mg", strength: "10mg", vialSize: "3ml", basePrice: "110.00", quantityOnHand: 60 },
    ],
  });

  await upsertFamily({
    name: "Glow Compound",
    slug: "glow-compound",
    description:
      "GHK-Cu copper peptide blend for skin and recovery protocols.",
    tags: ["GHKCu"],
    synonyms: ["GHK-Cu", "GHK Cu", "Copper Peptide"],
    ingredients: ["GHK-Cu"],
    skus: [
      { name: "Glow Compound 50mg", skuCode: "GLOW-50MG", variantLabel: "50mg", strength: "50mg", vialSize: "5ml", basePrice: "95.00", quantityOnHand: 45 },
    ],
  });

  // Recovery Stack bundle (§16)
  const existingBundle = await prisma.productSKU.findUnique({
    where: {
      tenantId_skuCode: { tenantId: tenant.id, skuCode: "RECOVERY-STACK" },
    },
  });
  if (!existingBundle) {
    await prisma.productSKU.create({
      data: {
        tenantId: tenant.id,
        name: "Recovery Stack",
        skuCode: "RECOVERY-STACK",
        basePrice: "175.00",
        isBundle: true,
        trackInventory: false,
        components: {
          create: [
            { componentSkuId: bpc.skuIds["BPC157-10MG"], quantity: 1 },
            { componentSkuId: tb.skuIds["TB500-10MG"], quantity: 1 },
          ],
        },
      },
    });
  }

  // Demo lot + COA — family-scoped: LOT-2406-A spans all BPC-157 variants
  const demoLot = await prisma.lot.upsert({
    where: {
      tenantId_familyId_lotNumber: {
        tenantId: tenant.id,
        familyId: bpc.family.id,
        lotNumber: "LOT-2406-A",
      },
    },
    update: {},
    create: {
      tenantId: tenant.id,
      familyId: bpc.family.id,
      lotNumber: "LOT-2406-A",
      batchNumber: "B-1182",
      quantity: 80,
      expirationDate: new Date("2027-06-30"),
      storageInstructions: "Store at 2–8°C away from light.",
    },
  });
  // Family images
  const existingImages = await prisma.productImage.count({
    where: { familyId: bpc.family.id },
  });
  if (existingImages === 0) {
    await prisma.productImage.createMany({
      data: [
        {
          tenantId: tenant.id,
          familyId: bpc.family.id,
          url: "https://placehold.co/640x480/e2e8f0/334155?text=BPC-157+Vial",
          altText: "BPC-157 vial",
          sortOrder: 0,
        },
        {
          tenantId: tenant.id,
          familyId: bpc.family.id,
          url: "https://placehold.co/640x480/e2e8f0/334155?text=BPC-157+Box",
          altText: "BPC-157 packaging",
          sortOrder: 1,
        },
      ],
    });
  }
  const existingCoa = await prisma.productDocument.findFirst({
    where: { lotId: demoLot.id, isCoa: true },
  });
  if (!existingCoa) {
    await prisma.productDocument.create({
      data: {
        tenantId: tenant.id,
        skuId: bpc.skuIds["BPC157-10MG"],
        lotId: demoLot.id,
        name: "COA — LOT-2406-A",
        url: "https://example.com/coa/LOT-2406-A.pdf",
        isCoa: true,
      },
    });
  }

  // Demo restriction (§15): Revive Med Spa denied BPC-157 20mg
  const revive = await prisma.customerOrganization.findFirst({
    where: { tenantId: tenant.id, legalName: "Revive Med Spa" },
  });
  if (revive) {
    const existingRestriction = await prisma.productRestriction.findFirst({
      where: {
        tenantId: tenant.id,
        customerOrgId: revive.id,
        skuId: bpc.skuIds["BPC157-20MG"],
      },
    });
    if (!existingRestriction) {
      await prisma.productRestriction.create({
        data: {
          tenantId: tenant.id,
          customerOrgId: revive.id,
          skuId: bpc.skuIds["BPC157-20MG"],
          reason: "Demo: high-strength SKU restricted for this account",
        },
      });
    }
  }

  // ─── Phase D: pricing (codex §20-21, §77) ─────────────────────────────────
  const tierSeed = [
    { name: "Silver", rank: 1, minSpend: "25000" },
    { name: "Gold", rank: 2, minSpend: "100000" },
    { name: "Platinum", rank: 3, minSpend: "250000" },
  ];
  const tierIds: Record<string, string> = {};
  for (const tierInput of tierSeed) {
    const tier = await prisma.tier.upsert({
      where: { tenantId_name: { tenantId: tenant.id, name: tierInput.name } },
      update: {},
      create: {
        tenantId: tenant.id,
        name: tierInput.name,
        rank: tierInput.rank,
        minSpend: tierInput.minSpend,
        spendBasis: "LIFETIME",
      },
    });
    tierIds[tierInput.name] = tier.id;
  }

  // Tier prices for BPC-157 10mg (standard $80): Silver 76, Gold 72, Platinum 68
  const tierPriceSeed: { tier: string; sku: string; price: string }[] = [
    { tier: "Silver", sku: "BPC157-10MG", price: "76.00" },
    { tier: "Gold", sku: "BPC157-10MG", price: "72.00" },
    { tier: "Platinum", sku: "BPC157-10MG", price: "68.00" },
    { tier: "Gold", sku: "TB500-10MG", price: "99.00" },
  ];
  for (const entry of tierPriceSeed) {
    const sku = await prisma.productSKU.findUnique({
      where: { tenantId_skuCode: { tenantId: tenant.id, skuCode: entry.sku } },
    });
    if (!sku) continue;
    await prisma.tierPrice.upsert({
      where: { tierId_skuId: { tierId: tierIds[entry.tier], skuId: sku.id } },
      update: {},
      create: {
        tenantId: tenant.id,
        tierId: tierIds[entry.tier],
        skuId: sku.id,
        price: entry.price,
      },
    });
  }

  // Tier assignments: Pure Aesthetics → Gold (manual override), Revive → Silver
  await prisma.customerOrganization.update({
    where: { id: pureAesthetics.id },
    data: { tierId: tierIds["Gold"], tierMode: "MANUAL_OVERRIDE" },
  });
  if (revive) {
    await prisma.customerOrganization.update({
      where: { id: revive.id },
      data: { tierId: tierIds["Silver"], tierMode: "AUTOMATIC" },
    });
  }

  // Negotiated price (§20.1): Pure Aesthetics pays $68 for BPC-157 10mg
  const bpc10 = await prisma.productSKU.findUnique({
    where: {
      tenantId_skuCode: { tenantId: tenant.id, skuCode: "BPC157-10MG" },
    },
  });
  if (bpc10) {
    await prisma.customerPriceOverride.upsert({
      where: {
        customerOrgId_skuId: {
          customerOrgId: pureAesthetics.id,
          skuId: bpc10.id,
        },
      },
      update: {},
      create: {
        tenantId: tenant.id,
        customerOrgId: pureAesthetics.id,
        skuId: bpc10.id,
        price: "68.00",
        note: "2026 negotiated rate",
      },
    });
  }

  // Quantity rules (§20.2): same-SKU bulk + family volume
  const existingSkuRule = await prisma.quantityRule.findFirst({
    where: { tenantId: tenant.id, name: "BPC-157 10mg bulk (5+)" },
  });
  if (!existingSkuRule && bpc10) {
    await prisma.quantityRule.create({
      data: {
        tenantId: tenant.id,
        name: "BPC-157 10mg bulk (5+)",
        scope: "SAME_SKU",
        threshold: 5,
        discountType: "PERCENT",
        discountValue: "10.00",
        skus: { create: [{ skuId: bpc10.id }] },
      },
    });
  }
  const tbFamily = await prisma.productFamily.findUnique({
    where: { tenantId_slug: { tenantId: tenant.id, slug: "tb-500" } },
  });
  const existingFamilyRule = await prisma.quantityRule.findFirst({
    where: { tenantId: tenant.id, name: "TB-500 family volume (3+)" },
  });
  if (!existingFamilyRule && tbFamily) {
    await prisma.quantityRule.create({
      data: {
        tenantId: tenant.id,
        name: "TB-500 family volume (3+)",
        scope: "FAMILY",
        threshold: 3,
        discountType: "PERCENT",
        discountValue: "10.00",
        families: { create: [{ familyId: tbFamily.id }] },
      },
    });
  }

  // Promotion (§20.3 example): 10% off BPC-157, Silver+Gold only, excludes
  // Pure Aesthetics (protects their negotiated pricing), not stackable
  const bpcFamily = await prisma.productFamily.findUnique({
    where: { tenantId_slug: { tenantId: tenant.id, slug: "bpc-157" } },
  });
  const existingPromo = await prisma.promotion.findFirst({
    where: { tenantId: tenant.id, name: "10% off BPC-157" },
  });
  if (!existingPromo && bpcFamily) {
    await prisma.promotion.create({
      data: {
        tenantId: tenant.id,
        name: "10% off BPC-157",
        benefit: "PERCENT",
        value: "10.00",
        stackable: false,
        eligibleTierIds: [tierIds["Silver"], tierIds["Gold"]],
        excludedOrgIds: [pureAesthetics.id],
        families: { create: [{ familyId: bpcFamily.id }] },
      },
    });
  }

  // ─── Phase E: address + dev payment method for Pure Aesthetics ────────────
  const danUser = await prisma.user.findUnique({
    where: { email: "dan@pureaesthetics.example" },
  });
  const existingAddress = await prisma.customerAddress.findFirst({
    where: { customerOrgId: pureAesthetics.id },
  });
  if (!existingAddress) {
    await prisma.customerAddress.create({
      data: {
        tenantId: tenant.id,
        customerOrgId: pureAesthetics.id,
        label: "Raleigh HQ",
        contactName: "Dr. Dan",
        address1: "100 Glenwood Ave",
        city: "Raleigh",
        state: "NC",
        postalCode: "27603",
        isDefaultShipping: true,
        isDefaultBilling: true,
      },
    });
  }
  const existingMethod = await prisma.paymentMethod.findFirst({
    where: { customerOrgId: pureAesthetics.id },
  });
  if (!existingMethod && danUser) {
    await prisma.paymentMethod.create({
      data: {
        tenantId: tenant.id,
        customerOrgId: pureAesthetics.id,
        type: "CARD",
        label: "Visa Business",
        gatewayCustomerId: "devcus_seeded",
        gatewayMethodId: "devpm_seeded",
        last4: "4242",
        isDefault: true,
        createdByUserId: danUser.id,
      },
    });
  }

  // ─── Phase G: sales rep, loyalty accelerator, complementary products ──────
  const sarah = await prisma.user.findUnique({
    where: { email: "sarah@fyfmedical.com" },
  });
  if (sarah) {
    await prisma.customerOrganization.update({
      where: { id: pureAesthetics.id },
      data: { assignedSalesRepId: sarah.id },
    });
  }
  if (bpcFamily) {
    const existingAccelerator = await prisma.loyaltyAccelerator.findFirst({
      where: { tenantId: tenant.id, name: "2x points on BPC-157" },
    });
    if (!existingAccelerator) {
      await prisma.loyaltyAccelerator.create({
        data: {
          tenantId: tenant.id,
          name: "2x points on BPC-157",
          multiplier: "2.00",
          familyId: bpcFamily.id,
        },
      });
    }
    if (tbFamily) {
      await prisma.complementaryProduct.upsert({
        where: {
          familyId_recommendedFamilyId: {
            familyId: bpcFamily.id,
            recommendedFamilyId: tbFamily.id,
          },
        },
        update: {},
        create: {
          tenantId: tenant.id,
          familyId: bpcFamily.id,
          recommendedFamilyId: tbFamily.id,
        },
      });
      await prisma.complementaryProduct.upsert({
        where: {
          familyId_recommendedFamilyId: {
            familyId: tbFamily.id,
            recommendedFamilyId: bpcFamily.id,
          },
        },
        update: {},
        create: {
          tenantId: tenant.id,
          familyId: tbFamily.id,
          recommendedFamilyId: bpcFamily.id,
        },
      });
    }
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
