import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { badRequest, serverError } from "../../../../lib/api";
import { recordAudit } from "../../../../lib/orders";
import { notifyOrderSafely } from "../../../../lib/notifications";
import { buildPricedItems } from "../../../../lib/pricing";
import { prisma } from "../../../../lib/prisma";

const assignmentSchema = z.object({
  items: z.array(z.object({
    itemId: z.string().min(1),
    vendorId: z.string().min(1)
  }).strict()).min(1).max(100)
}).strict().refine(
  value => new Set(value.items.map(item => item.itemId)).size === value.items.length,
  "Each order item must be assigned exactly once."
);

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const parsed = assignmentSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);

  try {
    const order = await prisma.order.findUnique({
      where: { id: req.query.id },
      include: { items: true }
    });
    if (!order) return res.status(404).json({ error: "Order not found." });
    if (!["PENDING_ASSIGNMENT", "PENDING_APPROVAL"].includes(order.status)) {
      return badRequest(res, "Only orders awaiting supplier review can be assigned here.");
    }

    const requestedItems = parsed.data.items;
    if (
      requestedItems.length !== order.items.length
      || order.items.some(item => !requestedItems.some(assignment => assignment.itemId === item.id))
    ) {
      return badRequest(res, "Assign a supplier to every item in the order.");
    }

    const vendorIds = [...new Set(requestedItems.map(item => item.vendorId))];
    const productIds = order.items.map(item => item.productId);
    const [vendors, offers] = await Promise.all([
      prisma.vendor.findMany({ where: { id: { in: vendorIds } }, select: { id: true } }),
      prisma.vendorProduct.findMany({
        where: { vendorId: { in: vendorIds }, productId: { in: productIds }, active: true },
        select: { vendorId: true, productId: true }
      })
    ]);
    if (vendors.length !== vendorIds.length) return badRequest(res, "One or more selected suppliers are unavailable.");

    const offeredProducts = new Set(offers.map(offer => `${offer.vendorId}:${offer.productId}`));
    const requestedByItemId = new Map(requestedItems.map(item => [item.itemId, item.vendorId]));
    const unsupportedItems = order.items.filter(item => !offeredProducts.has(`${requestedByItemId.get(item.id)}:${item.productId}`));
    if (unsupportedItems.length) {
      return badRequest(res, "A selected supplier no longer offers one or more assigned vegetables. Refresh the order and choose another supplier.");
    }

    const quotesByProductId = new Map();
    if (order.branchId) {
      const groups = new Map();
      for (const item of order.items) {
        const vendorId = requestedByItemId.get(item.id);
        if (!groups.has(vendorId)) groups.set(vendorId, []);
        groups.get(vendorId).push({
          productId: item.productId,
          productName: item.productName || undefined,
          quantity: Number(item.quantity),
          note: item.note
        });
      }
      try {
        const quotedGroups = await Promise.all([...groups.entries()].map(([vendorId, items]) =>
          buildPricedItems({
            restaurantId: order.restaurantId,
            branchId: order.branchId,
            vendorId,
            items
          })
        ));
        for (const item of quotedGroups.flat()) quotesByProductId.set(item.productId, item);
      } catch (error) {
        if (error.message && (
          error.message.includes("not in this vendor's active price list")
          || error.message.startsWith("Vendor margin is not configured")
        )) return badRequest(res, error.message);
        throw error;
      }
    }

    const allAssignedVendorIds = order.items.map(item => requestedByItemId.get(item.id));
    const uniqueVendorIds = [...new Set(allAssignedVendorIds)];
    await prisma.$transaction(async tx => {
      for (const item of order.items) {
        const vendorId = requestedByItemId.get(item.id);
        const quote = quotesByProductId.get(item.productId);
        await tx.orderItem.update({
          where: { id: item.id },
          data: {
            vendorId,
            vendorPrice: quote?.vendorPrice ?? null,
            marginType: quote?.marginType ?? null,
            marginValue: quote?.marginValue ?? null,
            discountType: quote?.discountType ?? null,
            discountValue: quote?.discountValue ?? null,
            unitPrice: quote?.unitPrice ?? null,
            availability: "UNREVIEWED",
            unavailableNote: "",
            dispatchedAt: null
          }
        });
      }
      await tx.order.update({
        where: { id: order.id },
        data: {
          assignedVendorId: uniqueVendorIds.length === 1 ? uniqueVendorIds[0] : null,
          status: "PENDING_APPROVAL",
          approvedById: null,
          approvedAt: null
        }
      });
      await recordAudit(tx, {
        orderId: order.id,
        actorId: auth.user.id,
        action: "ORDER_SUPPLIERS_ASSIGNED",
        details: JSON.stringify(order.items.map(item => ({
          itemId: item.id,
          vendorId: requestedByItemId.get(item.id)
        })))
      });
    }, { maxWait: 10000, timeout: 30000 });

    const notificationSent = await notifyOrderSafely({
      orderId: order.id,
      eventType: "ORDER_SUPPLIERS_ASSIGNED",
      title: "Order ready for approval",
      actorId: auth.user.id,
      audience: ["ADMIN", "RESTAURANT"],
      message: {
        ADMIN: `Supplier assignments and a price quote are ready for order ${order.reference}.`,
        RESTAURANT: `Suppliers and a price quote are ready for order ${order.reference}. Please review and approve it.`
      }
    });
    return res.status(200).json({ status: "PENDING_APPROVAL", notificationWarning: !notificationSent });
  } catch (error) {
    return serverError(res, error);
  }
}
