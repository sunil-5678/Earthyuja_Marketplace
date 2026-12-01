import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { recordAudit } from "../../../../lib/orders";
import { notifyOrderSafely } from "../../../../lib/notifications";
import { prisma } from "../../../../lib/prisma";
import { serverError } from "../../../../lib/api";
import { isRestaurantRole } from "../../../../lib/roles";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res });
  if (!auth.user) return res.status(auth.status).json({ error: "Sign in to continue." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  if (!["ADMIN", "RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"].includes(auth.user.role)) return res.status(403).json({ error: "Only restaurant users and admins can cancel orders." });
  try {
    const where = isRestaurantRole(auth.user.role)
      ? {
        id: req.query.id,
        restaurantId: auth.user.restaurantId,
        ...(auth.user.role === "BRANCH_MANAGER" ? { branchId: auth.user.branchId } : {}),
        ...(auth.user.role === "KITCHEN_MANAGER" ? { kitchenId: auth.user.kitchenId } : {})
      }
      : { id: req.query.id };
    const order = await prisma.order.findFirst({ where });
    if (!order) return res.status(404).json({ error: "Order not found." });
    if (["DISPATCHED", "RECEIVED", "CLOSED", "CANCELLED"].includes(order.status)) return res.status(400).json({ error: "Orders cannot be cancelled after dispatch." });
    await prisma.$transaction(async tx => {
      await tx.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
      await recordAudit(tx, { orderId: order.id, actorId: auth.user.id, action: "ORDER_CANCELLED" });
    }, { maxWait: 5000, timeout: 10000 });
    const notificationSent = await notifyOrderSafely({
      orderId: order.id,
      eventType: "ORDER_CANCELLED",
      title: "Order cancelled",
      actorId: auth.user.id,
      audience: ["ADMIN", "RESTAURANT", ...(["PENDING_ASSIGNMENT", "PENDING_APPROVAL"].includes(order.status) ? [] : ["VENDOR"])],
      message: {
        ADMIN: `Order ${order.reference} was cancelled.`,
        RESTAURANT: `Your kitchen order ${order.reference} was cancelled.`,
        VENDOR: `Order ${order.reference} was cancelled. No further action is needed.`
      }
    });
    return res.status(200).json({ status: "CANCELLED", notificationWarning: !notificationSent });
  } catch (error) {
    return serverError(res, error);
  }
}
