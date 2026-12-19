import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { badRequest, serverError } from "../../../../lib/api";
import { recordAudit } from "../../../../lib/orders";
import { notifyOrderSafely } from "../../../../lib/notifications";
import { prisma } from "../../../../lib/prisma";

const dispatchableStatuses = ["ASSIGNED", "REASSIGNED", "PARTIALLY_AVAILABLE", "AVAILABILITY_REPORTED"];

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["VENDOR"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Vendor access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");

  try {
    const order = await prisma.order.findFirst({
      where: { id: req.query.id, items: { some: { vendorId: auth.user.vendorId } } },
      include: { items: { select: { id: true, vendorId: true, availability: true, dispatchedAt: true } } }
    });
    if (!order) return res.status(404).json({ error: "Assigned order not found." });
    if (!dispatchableStatuses.includes(order.status)) {
      return badRequest(res, "This order is not ready to be marked as dispatched.");
    }
    if (order.items.some(item => item.availability === "UNAVAILABLE" && item.vendorId)) {
      return badRequest(res, "The admin must reassign unavailable items or approve sourcing them separately before vendors can dispatch.");
    }

    const vendorItems = order.items.filter(item => item.vendorId === auth.user.vendorId);
    if (vendorItems.some(item => item.availability === "UNREVIEWED")) {
      return badRequest(res, "Review availability for every item assigned to your account before dispatch.");
    }
    const dispatchableItems = vendorItems.filter(item => item.availability !== "UNAVAILABLE" && !item.dispatchedAt);
    if (!dispatchableItems.length) return badRequest(res, "Your available items have already been dispatched or no dispatch is required.");

    await prisma.$transaction(async tx => {
      await tx.orderItem.updateMany({
        where: {
          orderId: order.id,
          vendorId: auth.user.vendorId,
          availability: { not: "UNAVAILABLE" },
          dispatchedAt: null
        },
        data: { dispatchedAt: new Date() }
      });
      await recordAudit(tx, {
        orderId: order.id,
        actorId: auth.user.id,
        action: "VENDOR_ITEMS_DISPATCHED",
        details: auth.user.vendorId
      });
    }, { maxWait: 5000, timeout: 10000 });

    const currentItems = await prisma.orderItem.findMany({
      where: { orderId: order.id },
      select: { availability: true, dispatchedAt: true }
    });
    const allAvailableItemsDispatched = currentItems
      .filter(item => item.availability !== "UNAVAILABLE")
      .every(item => item.dispatchedAt);
    const finalized = allAvailableItemsDispatched
      ? await prisma.order.updateMany({
        where: { id: order.id, status: { in: dispatchableStatuses } },
        data: { status: "DISPATCHED" }
      })
      : { count: 0 };
    if (finalized.count) {
      await prisma.auditEvent.create({
        data: {
          orderId: order.id,
          actorId: auth.user.id,
          action: "ORDER_DISPATCHED"
        }
      });
    }

    let notificationSent = true;
    if (finalized.count) {
      notificationSent = await notifyOrderSafely({
        orderId: order.id,
        eventType: "ORDER_DISPATCHED",
        title: "Order dispatched",
        actorId: auth.user.id,
        audience: ["ADMIN", "RESTAURANT", "VENDOR"],
        message: {
          ADMIN: `All available items in order ${order.reference} have been dispatched by their suppliers.`,
          RESTAURANT: `The available items in order ${order.reference} have been dispatched. Confirm receipt when they arrive.`,
          VENDOR: `All available items in order ${order.reference} have been dispatched.`
        }
      });
    } else if (!allAvailableItemsDispatched) {
      notificationSent = await notifyOrderSafely({
        orderId: order.id,
        eventType: "ORDER_VENDOR_ITEMS_DISPATCHED",
        title: "Your items dispatched",
        actorId: auth.user.id,
        audience: ["ADMIN", "VENDOR"],
        message: {
          ADMIN: `A supplier dispatched their items for order ${order.reference}; other suppliers may still be preparing their items.`,
          VENDOR: `Your items in order ${order.reference} were marked as dispatched.`
        }
      });
    }
    return res.status(200).json({
      status: allAvailableItemsDispatched ? "DISPATCHED" : order.status,
      allAvailableItemsDispatched,
      notificationWarning: !notificationSent
    });
  } catch (error) {
    return serverError(res, error);
  }
}
