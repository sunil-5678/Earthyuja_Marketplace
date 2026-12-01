import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { badRequest, serverError } from "../../../../lib/api";
import { recordAudit } from "../../../../lib/orders";
import { notifyOrderSafely } from "../../../../lib/notifications";
import { prisma } from "../../../../lib/prisma";

const dispatchableStatuses = ["ASSIGNED", "REASSIGNED", "PARTIALLY_AVAILABLE"];

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["VENDOR"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Vendor access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");

  try {
    const order = await prisma.order.findFirst({
      where: { id: req.query.id, items: { some: { vendorId: auth.user.vendorId } } },
      include: { items: { select: { vendorId: true, availability: true } } }
    });
    if (!order) return res.status(404).json({ error: "Assigned order not found." });
    if (!dispatchableStatuses.includes(order.status)) {
      return badRequest(res, "This order is not ready to be marked as dispatched.");
    }
    if (order.items.some(item => item.vendorId !== auth.user.vendorId)) {
      return badRequest(res, "Only one vendor can mark an order dispatched when assigned every item.");
    }
    if (order.items.some(item => item.availability === "UNREVIEWED")) {
      return badRequest(res, "Review availability for every item before marking the order dispatched.");
    }

    const dispatched = await prisma.$transaction(async tx => {
      const result = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: { status: "DISPATCHED" }
      });
      if (!result.count) return false;
      await recordAudit(tx, { orderId: order.id, actorId: auth.user.id, action: "ORDER_DISPATCHED" });
      return true;
    }, { maxWait: 5000, timeout: 10000 });
    if (!dispatched) return res.status(409).json({ error: "This order changed before dispatch could be recorded. Refresh and try again." });

    const notificationSent = await notifyOrderSafely({
      orderId: order.id,
      eventType: "ORDER_DISPATCHED",
      title: "Order dispatched",
      actorId: auth.user.id,
      audience: ["ADMIN", "RESTAURANT", "VENDOR"],
      message: {
        ADMIN: `The vendor marked order ${order.reference} as dispatched.`,
        RESTAURANT: `The vendor dispatched order ${order.reference}. Confirm receipt when it arrives.`,
        VENDOR: `Order ${order.reference} was marked as dispatched.`
      }
    });
    return res.status(200).json({ status: "DISPATCHED", notificationWarning: !notificationSent });
  } catch (error) {
    return serverError(res, error);
  }
}
