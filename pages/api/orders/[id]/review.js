import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { badRequest, serverError } from "../../../../lib/api";
import { notifyOrderSafely } from "../../../../lib/notifications";
import { recordAudit } from "../../../../lib/orders";
import { buildPricedItems } from "../../../../lib/pricing";
import { prisma } from "../../../../lib/prisma";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const parsed = z.discriminatedUnion("decision", [
    z.object({ decision: z.literal("PARTIAL") }).strict(),
    z.object({ decision: z.literal("REASSIGN"), vendorId: z.string().min(1) }).strict()
  ]).safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
  try {
    const order = await prisma.order.findUnique({ where: { id: req.query.id }, include: { items: true } });
    if (!order) return res.status(404).json({ error: "Order not found." });
    if (!order.items.some(item => item.availability === "UNAVAILABLE")) return badRequest(res, "This order has no unavailable items to review.");
    if (parsed.data.decision === "PARTIAL") {
      await prisma.$transaction(async tx => {
        await tx.order.update({ where: { id: order.id }, data: { status: "PARTIALLY_AVAILABLE" } });
        await recordAudit(tx, { orderId: order.id, actorId: auth.user.id, action: "PARTIAL_ORDER_APPROVED" });
      }, { maxWait: 5000, timeout: 10000 });
      const notificationSent = await notifyOrderSafely({
        orderId: order.id,
        eventType: "ORDER_PARTIALLY_APPROVED",
        title: "Partial order approved",
        actorId: auth.user.id,
        audience: ["ADMIN", "RESTAURANT", "VENDOR"],
        message: {
          ADMIN: `The available items in order ${order.reference} were approved to proceed.`,
          RESTAURANT: `The available items in your order ${order.reference} will proceed. Please source the unavailable vegetables separately.`,
          VENDOR: `The available items in order ${order.reference} were approved to proceed. No replacement supply is needed.`
        }
      });
      return res.status(200).json({ status: "PARTIALLY_AVAILABLE", notificationWarning: !notificationSent });
    }
    const vendor = await prisma.vendor.findUnique({ where: { id: parsed.data.vendorId }, select: { id: true } });
    if (!vendor) return badRequest(res, "Choose an existing vendor.");
    let pricedItems = order.items;
    if (order.branchId) {
      try {
        pricedItems = await buildPricedItems({
          restaurantId: order.restaurantId,
          branchId: order.branchId,
          vendorId: vendor.id,
          items: order.items.map(item => ({
            productId: item.productId,
            productName: item.productName || undefined,
            quantity: Number(item.quantity),
            note: item.note
          }))
        });
      } catch (error) {
        if (error.message && (
          error.message.includes("not in this vendor's active price list")
          || error.message.startsWith("Vendor margin is not configured")
        )) return badRequest(res, error.message);
        throw error;
      }
    }
    await prisma.$transaction(async tx => {
      await tx.order.update({
        where: { id: order.id },
        data: {
          assignedVendorId: vendor.id,
          status: order.branchId ? "PENDING_APPROVAL" : "REASSIGNED",
          items: {
            update: pricedItems.map((item, index) => ({
              where: { id: order.items[index].id },
              data: {
                vendorId: vendor.id,
                ...(order.branchId ? {
                  vendorPrice: item.vendorPrice,
                  marginType: item.marginType,
                  marginValue: item.marginValue,
                  discountType: item.discountType,
                  discountValue: item.discountValue,
                  unitPrice: item.unitPrice
                } : {}),
                availability: "UNREVIEWED",
                unavailableNote: ""
              }
            }))
          }
        }
      });
      await recordAudit(tx, { orderId: order.id, actorId: auth.user.id, action: "ORDER_REASSIGNED", details: vendor.id });
    }, { maxWait: 5000, timeout: 10000 });
    const notificationSent = await notifyOrderSafely({
      orderId: order.id,
      eventType: "ORDER_REASSIGNED",
      title: "Order reassigned",
      actorId: auth.user.id,
      audience: ["ADMIN", "RESTAURANT"],
      additionalVendorIds: order.items.map(item => item.vendorId),
      message: {
        ADMIN: `Order ${order.reference} was reassigned after an unavailable vegetable was reported.`,
        RESTAURANT: order.branchId
          ? `A replacement vendor has quoted order ${order.reference}. Please review and approve the updated prices.`
          : `A vegetable was unavailable in order ${order.reference}; the admin arranged another supply source for the order.`,
        VENDOR: `Order ${order.reference} was reassigned. Review your Orders dashboard for updates.`
      }
    });
    return res.status(200).json({ status: order.branchId ? "PENDING_APPROVAL" : "REASSIGNED", notificationWarning: !notificationSent });
  } catch (error) {
    return serverError(res, error);
  }
}
