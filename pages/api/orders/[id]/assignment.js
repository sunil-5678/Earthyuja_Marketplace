import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { badRequest, serverError } from "../../../../lib/api";
import { recordAudit } from "../../../../lib/orders";
import { notifyOrderSafely } from "../../../../lib/notifications";
import { buildPricedItems } from "../../../../lib/pricing";
import { prisma } from "../../../../lib/prisma";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const parsed = z.object({ vendorId: z.string().min(1) }).strict().safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
  try {
    const [order, vendor] = await Promise.all([
      prisma.order.findUnique({ where: { id: req.query.id }, include: { items: true, branch: true } }),
      prisma.vendor.findUnique({ where: { id: parsed.data.vendorId }, select: { id: true } })
    ]);
    if (!order) return res.status(404).json({ error: "Order not found." });
    if (!vendor) return badRequest(res, "Choose an existing vendor.");
    if (["DISPATCHED", "RECEIVED", "CLOSED", "CANCELLED"].includes(order.status)) return badRequest(res, "Orders cannot be reassigned after dispatch.");
    const initial = order.status === "PENDING_ASSIGNMENT";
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
          status: order.branchId ? "PENDING_APPROVAL" : initial ? "ASSIGNED" : "REASSIGNED",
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
      if (initial) {
        const defaultAssignment = await tx.vendorAssignment.findFirst({
          where: { restaurantId: order.restaurantId, branchId: order.branchId, kitchenId: null, productId: null }
        });
        if (!defaultAssignment) {
          await tx.vendorAssignment.create({
            data: {
              restaurantId: order.restaurantId,
              branchId: order.branchId,
              vendorId: vendor.id
            }
          });
        } else {
          await tx.vendorAssignment.update({ where: { id: defaultAssignment.id }, data: { vendorId: vendor.id } });
        }
      }
      await recordAudit(tx, { orderId: order.id, actorId: auth.user.id, action: initial ? "INITIAL_VENDOR_ASSIGNED" : "ORDER_REASSIGNED", details: vendor.id });
    }, { maxWait: 10000, timeout: 30000 });
    const nextStatus = order.branchId ? "PENDING_APPROVAL" : initial ? "ASSIGNED" : "REASSIGNED";
    const notificationSent = await notifyOrderSafely({
      orderId: order.id,
      eventType: initial ? "ORDER_ASSIGNED" : "ORDER_REASSIGNED",
      title: initial ? "Vendor assigned" : "Order reassigned",
      actorId: auth.user.id,
      audience: ["ADMIN", "RESTAURANT"],
      additionalVendorIds: order.items.map(item => item.vendorId),
      message: {
        ADMIN: initial ? `A vendor was assigned to order ${order.reference}.` : `Order ${order.reference} was reassigned to another vendor.`,
        RESTAURANT: order.branchId
          ? `Your kitchen order ${order.reference} has a price quote ready for approval.`
          : `Your kitchen order ${order.reference} is now being handled. Check the order for updates.`,
        VENDOR: `Order ${order.reference} ${initial ? "has been assigned to" : "was updated for"} your vendor account. Open Orders to review it.`
      }
    });
    return res.status(200).json({ status: nextStatus, notificationWarning: !notificationSent });
  } catch (error) {
    if (error.code === "P2028") {
      console.error("Vendor assignment transaction timed out.", error);
      return res.status(503).json({ error: "Vendor assignment took too long to save. Please refresh orders and try again." });
    }
    return serverError(res, error);
  }
}
