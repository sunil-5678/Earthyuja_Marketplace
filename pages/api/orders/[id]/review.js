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
    z.object({ decision: z.literal("REASSIGN"), vendorId: z.string().min(1) }).strict(),
    z.object({
      decision: z.literal("REASSIGN_ITEM"),
      itemId: z.string().min(1),
      vendorId: z.string().min(1)
    }).strict(),
    z.object({ decision: z.literal("CONTINUE_ITEM"), itemId: z.string().min(1) }).strict()
  ]).safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
  try {
    const order = await prisma.order.findUnique({ where: { id: req.query.id }, include: { items: true } });
    if (!order) return res.status(404).json({ error: "Order not found." });
    if (parsed.data.decision === "REASSIGN_ITEM" || parsed.data.decision === "CONTINUE_ITEM") {
      if (!["ASSIGNED", "REASSIGNED", "PARTIALLY_AVAILABLE", "AVAILABILITY_REPORTED", "PENDING_APPROVAL"].includes(order.status)) {
        return badRequest(res, "This order is not awaiting an unavailable-item decision.");
      }
      const item = order.items.find(candidate =>
        candidate.id === parsed.data.itemId
        && candidate.availability === "UNAVAILABLE"
        && candidate.vendorId
      );
      if (!item) return badRequest(res, "This unavailable item has already been resolved or does not belong to this order.");

      if (parsed.data.decision === "CONTINUE_ITEM") {
        const nextStatus = await prisma.$transaction(async tx => {
          const updated = await tx.orderItem.updateMany({
            where: { id: item.id, availability: "UNAVAILABLE", vendorId: item.vendorId },
            data: { vendorId: null }
          });
          if (!updated.count) return null;
          const [currentOrder, currentItems] = await Promise.all([
            tx.order.findUnique({ where: { id: order.id }, select: { status: true } }),
            tx.orderItem.findMany({ where: { orderId: order.id }, select: { vendorId: true, availability: true } })
          ]);
          const hasUnresolvedItems = currentItems.some(candidate =>
            candidate.availability === "UNAVAILABLE" && candidate.vendorId
          );
          const assignedVendorIds = [...new Set(currentItems.map(candidate => candidate.vendorId).filter(Boolean))];
          const nextOrderStatus = currentOrder.status === "PENDING_APPROVAL"
            ? "PENDING_APPROVAL"
            : hasUnresolvedItems ? "AVAILABILITY_REPORTED" : "PARTIALLY_AVAILABLE";
          await tx.order.update({
            where: { id: order.id },
            data: {
              status: nextOrderStatus,
              assignedVendorId: currentItems.every(candidate => candidate.vendorId) && assignedVendorIds.length === 1
                ? assignedVendorIds[0]
                : null
            }
          });
          await recordAudit(tx, {
            orderId: order.id,
            actorId: auth.user.id,
            action: "UNAVAILABLE_ITEM_LEFT_UNASSIGNED",
            details: item.id
          });
          return nextOrderStatus;
        }, { maxWait: 5000, timeout: 10000 });
        if (!nextStatus) return res.status(409).json({ error: "This item was already updated. Refresh the order and try again." });

        const notificationSent = await notifyOrderSafely({
          orderId: order.id,
          eventType: "ORDER_ITEM_SOURCE_SEPARATELY",
          title: "Source unavailable item separately",
          actorId: auth.user.id,
          audience: ["ADMIN", "RESTAURANT"],
          message: {
            ADMIN: `${item.productName || item.productId} in order ${order.reference} was left unassigned for the restaurant to source separately.`,
            RESTAURANT: `${item.productName || item.productId} in order ${order.reference} is unavailable. Please source this item separately; the remaining available items will proceed.`
          }
        });
        return res.status(200).json({ status: nextStatus, notificationWarning: !notificationSent });
      }

      const { vendorId } = parsed.data;
      if (vendorId === item.vendorId) return badRequest(res, "Choose a different vendor for this unavailable item.");
      const [vendor, offer] = await Promise.all([
        prisma.vendor.findUnique({ where: { id: vendorId }, select: { id: true } }),
        prisma.vendorProduct.findUnique({
          where: { vendorId_productId: { vendorId, productId: item.productId } },
          select: { active: true }
        })
      ]);
      if (!vendor || !offer?.active) return badRequest(res, "The selected vendor does not currently offer this product.");

      let quote = null;
      if (order.branchId) {
        try {
          [quote] = await buildPricedItems({
            restaurantId: order.restaurantId,
            branchId: order.branchId,
            vendorId,
            items: [{
              productId: item.productId,
              productName: item.productName || undefined,
              quantity: Number(item.quantity),
              note: item.note
            }]
          });
        } catch (error) {
          if (error.message && (
            error.message.includes("not in this vendor's active price list")
            || error.message.startsWith("Vendor margin is not configured")
          )) return badRequest(res, error.message);
          throw error;
        }
      }

      const nextStatus = await prisma.$transaction(async tx => {
        const updated = await tx.orderItem.updateMany({
          where: { id: item.id, availability: "UNAVAILABLE", vendorId: item.vendorId },
          data: {
            vendorId,
            availability: "UNREVIEWED",
            unavailableNote: "",
            dispatchedAt: null,
            ...(quote ? {
              vendorPrice: quote.vendorPrice,
              marginType: quote.marginType,
              marginValue: quote.marginValue,
              discountType: quote.discountType,
              discountValue: quote.discountValue,
              unitPrice: quote.unitPrice
            } : {})
          }
        });
        if (!updated.count) return null;
        const [currentOrder, currentItems] = await Promise.all([
          tx.order.findUnique({ where: { id: order.id }, select: { status: true } }),
          tx.orderItem.findMany({ where: { orderId: order.id }, select: { vendorId: true, availability: true } })
        ]);
        const hasUnresolvedItems = currentItems.some(candidate =>
          candidate.availability === "UNAVAILABLE" && candidate.vendorId
        );
        const assignedVendorIds = [...new Set(currentItems.map(candidate => candidate.vendorId).filter(Boolean))];
        const nextOrderStatus = order.branchId
          ? "PENDING_APPROVAL"
          : hasUnresolvedItems
            ? "AVAILABILITY_REPORTED"
            : currentOrder.status === "PENDING_APPROVAL" ? "PENDING_APPROVAL" : "REASSIGNED";
        await tx.order.update({
          where: { id: order.id },
          data: {
            status: nextOrderStatus,
            assignedVendorId: currentItems.every(candidate => candidate.vendorId) && assignedVendorIds.length === 1
              ? assignedVendorIds[0]
              : null,
            ...(order.branchId ? { approvedById: null, approvedAt: null } : {})
          }
        });
        await recordAudit(tx, {
          orderId: order.id,
          actorId: auth.user.id,
          action: "UNAVAILABLE_ITEM_REASSIGNED",
          details: JSON.stringify({ itemId: item.id, previousVendorId: item.vendorId, vendorId })
        });
        return nextOrderStatus;
      }, { maxWait: 5000, timeout: 10000 });
      if (!nextStatus) return res.status(409).json({ error: "This item was already updated. Refresh the order and try again." });

      const notificationSent = await notifyOrderSafely({
        orderId: order.id,
        eventType: "ORDER_ITEM_REASSIGNED",
        title: order.branchId ? "Updated order quote ready" : "Unavailable item reassigned",
        actorId: auth.user.id,
        audience: order.branchId ? ["ADMIN", "RESTAURANT"] : ["ADMIN", "RESTAURANT", "VENDOR"],
        additionalVendorIds: [item.vendorId, vendorId],
        message: {
          ADMIN: `${item.productName || item.productId} in order ${order.reference} was reassigned to another vendor.`,
          RESTAURANT: order.branchId
            ? `${item.productName || item.productId} in order ${order.reference} has a replacement vendor. Please review and approve the updated quote.`
            : `${item.productName || item.productId} in order ${order.reference} has been reassigned to another vendor.`,
          VENDOR: `An item in order ${order.reference} was reassigned. Check your Orders dashboard for updates.`
        }
      });
      return res.status(200).json({ status: nextStatus, notificationWarning: !notificationSent });
    }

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
                unavailableNote: "",
                dispatchedAt: null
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
