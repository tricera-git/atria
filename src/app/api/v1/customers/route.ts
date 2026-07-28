import { prisma } from "@/lib/prisma";
import { apiJson, pageParams, requireApiKey, withApi } from "@/server/api-auth";

// GET /api/v1/customers — customer organizations (never customer-user auth
// data; API access is tenant-only per codex §51).
export const GET = withApi(async (request, _context: unknown, requestId) => {
  const key = await requireApiKey(request, "read:customers");
  const { take, cursor } = pageParams(request);
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? undefined;

  const organizations = await prisma.customerOrganization.findMany({
    where: {
      tenantId: key.tenantId,
      ...(status ? { status: status as never } : {}),
    },
    include: { tier: true },
    orderBy: { id: "asc" },
    take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const page = organizations.slice(0, take);

  return apiJson(
    {
      items: page.map((org) => ({
        id: org.id,
        legalName: org.legalName,
        dba: org.dba,
        businessType: org.businessType,
        status: org.status,
        tier: org.tier?.name ?? null,
        tags: Array.isArray(org.tags) ? org.tags : [],
        onboardingComplete: org.onboardingComplete,
        createdAt: org.createdAt.toISOString(),
      })),
      nextCursor:
        organizations.length > take ? page[page.length - 1]?.id : null,
    },
    requestId,
  );
});
