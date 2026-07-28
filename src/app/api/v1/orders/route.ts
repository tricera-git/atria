import { prisma } from "@/lib/prisma";
import { apiJson, pageParams, requireApiKey, withApi } from "@/server/api-auth";

// GET /api/v1/orders — orders with items and payment summary.
export const GET = withApi(async (request, _context: unknown, requestId) => {
  const key = await requireApiKey(request, "read:orders");
  const { take, cursor } = pageParams(request);
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? undefined;

  const orders = await prisma.order.findMany({
    where: {
      tenantId: key.tenantId,
      ...(status ? { status: status as never } : {}),
    },
    include: {
      organization: true,
      items: { include: { sku: true } },
      payments: true,
    },
    orderBy: { id: "asc" },
    take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const page = orders.slice(0, take);

  return apiJson(
    {
      items: page.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        placedAt: order.placedAt.toISOString(),
        customer: {
          id: order.customerOrgId,
          legalName: order.organization.legalName,
        },
        subtotal: Number(order.subtotal),
        total: Number(order.total),
        items: order.items.map((item) => ({
          skuCode: item.sku?.skuCode ?? null,
          name: item.sku?.name ?? null,
          quantity: item.quantity,
          unitPrice: Number(item.unitPrice),
          lineTotal: Number(item.lineTotal),
        })),
        payments: order.payments.map((payment) => ({
          status: payment.status,
          amount: Number(payment.amount),
          gatewayTransactionId: payment.gatewayTransactionId,
        })),
      })),
      nextCursor: orders.length > take ? page[page.length - 1]?.id : null,
    },
    requestId,
  );
});
