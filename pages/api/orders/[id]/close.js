import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { recordAudit } from "../../../../lib/orders";
import { notifyOrderSafely } from "../../../../lib/notifications";
import { prisma } from "../../../../lib/prisma";
import { badRequest, serverError } from "../../../../lib/api";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  try {
    const order = await prisma.order.findUnique({ where: { id: req.query.id } });
    if (!order) return res.status(404).json({ error: "Order not found." });
    if (["CLOSED", "CANCELLED"].includes(order.status)) return badRequest(res, "This order is already closed or cancelled.");
    if (order.status !== "RECEIVED") return badRequest(res, "The restaurant must confirm receipt before the admin can close this order.");
    await prisma.$transaction(async tx => {
      await tx.order.update({ where: { id: order.id }, data: { status: "CLOSED" } });
      await recordAudit(tx, { orderId: order.id, actorId: auth.user.id, action: "ORDER_CLOSED" });
    }, { maxWait: 5000, timeout: 10000 });
    const notificationSent = await notifyOrderSafely({
      orderId: order.id,
      eventType: "ORDER_CLOSED",
      title: "Order closed",
      actorId: auth.user.id,
      audience: ["ADMIN", "RESTAURANT", ...(["PENDING_ASSIGNMENT", "PENDING_APPROVAL"].includes(order.status) ? [] : ["VENDOR"])],
      message: {
        ADMIN: `Order ${order.reference} was closed.`,
        RESTAURANT: `Your kitchen order ${order.reference} is complete.`,
        VENDOR: `Order ${order.reference} is closed. No further action is needed.`
      }
    });
    return res.status(200).json({ status: "CLOSED", notificationWarning: !notificationSent });
  } catch (error) {
    return serverError(res, error);
  }
}
