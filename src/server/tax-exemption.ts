import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";

// Tax exemption (codex §34): customer submits a certificate, staff review and
// approve/reject, expiration is tracked. Uploading a document never makes an
// organization exempt — only an APPROVED, unexpired certificate does.

export async function submitTaxCertificate(input: {
  tenantId: string;
  customerOrgId: string;
  documentUrl: string;
  jurisdiction: string;
  certificateNumber?: string;
  issueDate?: string;
  expirationDate?: string;
  userId: string;
}): Promise<void> {
  if (!input.documentUrl.trim()) throw new Error("A document URL is required.");
  if (!input.jurisdiction.trim()) throw new Error("Jurisdiction is required.");
  await prisma.$transaction(async (tx) => {
    const certificate = await tx.taxExemptionCertificate.create({
      data: {
        tenantId: input.tenantId,
        customerOrgId: input.customerOrgId,
        documentUrl: input.documentUrl.trim(),
        jurisdiction: input.jurisdiction.trim(),
        certificateNumber: input.certificateNumber?.trim() || null,
        issueDate: input.issueDate ? new Date(input.issueDate) : null,
        expirationDate: input.expirationDate
          ? new Date(input.expirationDate)
          : null,
        createdByUserId: input.userId,
      },
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.userId,
        action: "tax_exemption.submitted",
        entityType: "TaxExemptionCertificate",
        entityId: certificate.id,
        newValue: { jurisdiction: input.jurisdiction },
        metadata: { customerOrgId: input.customerOrgId },
      },
      tx,
    );
  });
}

export async function reviewTaxCertificate(input: {
  tenantId: string;
  certificateId: string;
  approve: boolean;
  note?: string;
  actorUserId: string;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const certificate = await tx.taxExemptionCertificate.findFirst({
      where: {
        id: input.certificateId,
        tenantId: input.tenantId,
        status: "PENDING",
      },
    });
    if (!certificate) throw new Error("Pending certificate not found.");
    await tx.taxExemptionCertificate.update({
      where: { id: certificate.id },
      data: {
        status: input.approve ? "APPROVED" : "REJECTED",
        reviewNote: input.note?.trim() || null,
        approvedById: input.actorUserId,
        approvedAt: new Date(),
      },
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        action: input.approve
          ? "tax_exemption.approved"
          : "tax_exemption.rejected",
        entityType: "TaxExemptionCertificate",
        entityId: certificate.id,
        metadata: { customerOrgId: certificate.customerOrgId },
      },
      tx,
    );
  });
}

// An org is tax-exempt when it holds an APPROVED certificate that has not
// expired.
export async function isTaxExempt(
  tenantId: string,
  customerOrgId: string,
): Promise<boolean> {
  const certificate = await prisma.taxExemptionCertificate.findFirst({
    where: {
      tenantId,
      customerOrgId,
      status: "APPROVED",
      OR: [{ expirationDate: null }, { expirationDate: { gt: new Date() } }],
    },
  });
  return Boolean(certificate);
}
