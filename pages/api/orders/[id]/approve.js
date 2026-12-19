import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { badRequest, serverError } from "../../../../lib/api";
import { recordAudit } from "../../../../lib/orders";
import { notifyOrderSafely } from "../../../../lib/notifications";
import { prisma } from "../../../../lib/prisma";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["RESTAURANT_OWNER", "BRANCH_MANAGER"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Restaurant approval access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");

  try {
    const order = await prisma.order.findFirst({
      where: {
        id: req.query.id,
        restaurantId: auth.user.restaurantId,
        ...(auth.user.role === "BRANCH_MANAGER" ? { branchId: auth.user.branchId } : {})
      },
      include: { branch: true }
    });
    if (!order) return res.status(404).json({ error: "Order not found in your account." });
    if (order.status !== "PENDING_APPROVAL") return badRequest(res, "This order is not awaiting approval.");
    const unresolvedUnavailableItems = await prisma.orderItem.count({
      where: { orderId: order.id, availability: "UNAVAILABLE", vendorId: { not: null } }
    });
    if (unresolvedUnavailableItems) {
      return badRequest(res, "The admin must resolve every unavailable item before this quote can be approved.");
    }

    const branchCount = await prisma.branch.count({ where: { restaurantId: order.restaurantId } });
    if (branchCount > 1 && auth.user.role !== "BRANCH_MANAGER") {
      return res.status(403).json({ error: "In a multi-branch restaurant, the branch manager approves this order." });
    }
    if (branchCount <= 1 && auth.user.role !== "RESTAURANT_OWNER") {
      return res.status(403).json({ error: "Only the restaurant owner approves orders for a single-branch restaurant." });
    }

    const approved = await prisma.$transaction(async tx => {
      const result = await tx.order.updateMany({
        where: { id: order.id, status: "PENDING_APPROVAL" },
        data: { status: "ASSIGNED", approvedById: auth.user.id, approvedAt: new Date() }
      });
      if (!result.count) return false;
      await recordAudit(tx, { orderId: order.id, actorId: auth.user.id, action: "ORDER_APPROVED" });
      return true;
    }, { maxWait: 5000, timeout: 10000 });
    if (!approved) return res.status(409).json({ error: "This order has already been approved or changed." });

    const notificationSent = await notifyOrderSafely({
      orderId: order.id,
      eventType: "ORDER_APPROVED",
      title: "Order approved",
      actorId: auth.user.id,
      audience: ["ADMIN", "RESTAURANT", "VENDOR"],
      message: {
        ADMIN: `Order ${order.reference} was approved and is ready for vendor fulfillment.`,
        RESTAURANT: `Order ${order.reference} was approved and is ready for vendor fulfillment.`,
        VENDOR: `Order ${order.reference} was approved. Open Orders to review the request.`
      }
    });
    return res.status(200).json({ status: "ASSIGNED", notificationWarning: !notificationSent });
  } catch (error) {
    return serverError(res, error);
  }
}
