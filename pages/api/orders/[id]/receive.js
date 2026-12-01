import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { badRequest, serverError } from "../../../../lib/api";
import { recordAudit } from "../../../../lib/orders";
import { notifyOrderSafely } from "../../../../lib/notifications";
import { prisma } from "../../../../lib/prisma";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["RESTAURANT_OWNER", "BRANCH_MANAGER"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Restaurant order access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");

  try {
    const order = await prisma.order.findFirst({
      where: {
        id: req.query.id,
        restaurantId: auth.user.restaurantId,
        ...(auth.user.role === "BRANCH_MANAGER" ? { branchId: auth.user.branchId } : {})
      }
    });
    if (!order) return res.status(404).json({ error: "Order not found in your account." });
    if (order.status !== "DISPATCHED") return badRequest(res, "Only dispatched orders can be confirmed as received.");

    const branchCount = await prisma.branch.count({ where: { restaurantId: order.restaurantId } });
    if (branchCount > 1 && auth.user.role !== "BRANCH_MANAGER") {
      return res.status(403).json({ error: "In a multi-branch restaurant, the branch manager confirms receipt." });
    }
    if (branchCount <= 1 && auth.user.role !== "RESTAURANT_OWNER") {
      return res.status(403).json({ error: "Only the restaurant owner confirms receipt for a single-branch restaurant." });
    }

    const received = await prisma.$transaction(async tx => {
      const result = await tx.order.updateMany({
        where: { id: order.id, status: "DISPATCHED" },
        data: { status: "RECEIVED" }
      });
      if (!result.count) return false;
      await recordAudit(tx, { orderId: order.id, actorId: auth.user.id, action: "ORDER_RECEIVED" });
      return true;
    }, { maxWait: 5000, timeout: 10000 });
    if (!received) return res.status(409).json({ error: "This order changed before receipt could be recorded. Refresh and try again." });

    const notificationSent = await notifyOrderSafely({
      orderId: order.id,
      eventType: "ORDER_RECEIVED",
      title: "Order received",
      actorId: auth.user.id,
      audience: ["ADMIN", "RESTAURANT", "VENDOR"],
      message: {
        ADMIN: `The restaurant confirmed receipt of order ${order.reference}. It is ready to close.`,
        RESTAURANT: `Receipt of order ${order.reference} was confirmed.`,
        VENDOR: `The restaurant confirmed receipt of order ${order.reference}.`
      }
    });
    return res.status(200).json({ status: "RECEIVED", notificationWarning: !notificationSent });
  } catch (error) {
    return serverError(res, error);
  }
}
