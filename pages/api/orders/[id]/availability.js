import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { badRequest, serverError } from "../../../../lib/api";
import { notifyOrderSafely } from "../../../../lib/notifications";
import { prisma } from "../../../../lib/prisma";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["VENDOR"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Vendor access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const parsed = z.object({
    itemId: z.string().min(1),
    available: z.boolean(),
    note: z.string().max(500).optional().default("")
  }).strict().safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
  try {
    const order = await prisma.order.findFirst({
      where: { id: req.query.id, items: { some: { id: parsed.data.itemId, vendorId: auth.user.vendorId } } },
      include: { items: { include: { product: { select: { name: true } } } } }
    });
    if (!order) return res.status(404).json({ error: "Assigned order item not found." });
    if (order.status === "PENDING_APPROVAL") return badRequest(res, "The restaurant must approve the price quote before vendor review begins.");
    if (["DISPATCHED", "RECEIVED", "CLOSED", "CANCELLED"].includes(order.status)) return badRequest(res, "Availability cannot be changed after dispatch.");
    const availability = parsed.data.available ? "AVAILABLE" : "UNAVAILABLE";
    const unavailableNote = parsed.data.available ? "" : parsed.data.note || "Unavailable";
    await prisma.$transaction([
      prisma.orderItem.update({
        where: { id: parsed.data.itemId },
        data: { availability, unavailableNote }
      }),
      prisma.availabilityReport.create({
        data: { orderItemId: parsed.data.itemId, reportedById: auth.user.id, available: parsed.data.available, note: parsed.data.note }
      }),
      prisma.order.update({
        where: { id: order.id },
        data: {
          status: !parsed.data.available || order.items.some(item => item.id !== parsed.data.itemId && item.availability === "UNAVAILABLE")
            ? "AVAILABILITY_REPORTED"
            : order.status === "PARTIALLY_AVAILABLE" ? "PARTIALLY_AVAILABLE" : "ASSIGNED"
        }
      }),
      prisma.auditEvent.create({
        data: {
          orderId: order.id,
          actorId: auth.user.id,
          action: parsed.data.available ? "ITEM_MARKED_AVAILABLE" : "ITEM_MARKED_UNAVAILABLE",
          details: parsed.data.itemId
        }
      })
    ]);
    const item = order.items.find(candidate => candidate.id === parsed.data.itemId);
    const notificationSent = await notifyOrderSafely(parsed.data.available
      ? {
        orderId: order.id,
        eventType: "ORDER_ITEM_AVAILABLE",
        title: "Availability confirmed",
        actorId: auth.user.id,
        audience: ["ADMIN"],
        message: { ADMIN: `A vendor confirmed availability for an item in order ${order.reference}.` }
      }
      : {
        orderId: order.id,
        eventType: "ORDER_ITEM_UNAVAILABLE",
        title: "Vegetable unavailable",
        actorId: auth.user.id,
        audience: ["ADMIN", "RESTAURANT"],
        message: {
          ADMIN: `${item.productName || item.product.name} is unavailable for order ${order.reference}${unavailableNote ? `: ${unavailableNote}` : "."}`,
          RESTAURANT: `${item.productName || item.product.name} is unavailable for your order ${order.reference}. The admin will review the order.`
        }
      });
    return res.status(200).json({ status: parsed.data.available ? "AVAILABLE" : "UNAVAILABLE", notificationWarning: !notificationSent });
  } catch (error) {
    return serverError(res, error);
  }
}
