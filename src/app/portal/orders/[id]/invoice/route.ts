import { NextRequest, NextResponse } from "next/server";
import { getCustomerContext } from "@/server/customer-context";
import { getOrderForOrg } from "@/server/orders";
import { renderInvoicePdf } from "@/server/invoice-pdf";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  void request;
  const ctx = await getCustomerContext();
  if (!ctx || !ctx.can("orders:view")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  // Org-scoped lookup — customers can only render their own invoices
  const order = await getOrderForOrg(ctx.tenant.id, ctx.organization.id, id);
  if (!order) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const pdf = await renderInvoicePdf(ctx.tenant.id, order.id);
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="invoice-${order.orderNumber}.pdf"`,
    },
  });
}
