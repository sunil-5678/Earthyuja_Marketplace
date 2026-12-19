import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { recordAudit, resolveVendorSequences } from "../../../lib/orders";
import { notifyOrderSafely } from "../../../lib/notifications";
import { prisma } from "../../../lib/prisma";
import { isRestaurantRole } from "../../../lib/roles";

const editOrderSchema = z.object({
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.number().finite().positive().max(100000),
    note: z.string().max(500).optional().default("")
  })).min(1).max(100)
}).strict().refine(value => new Set(value.items.map(item => item.productId)).size === value.items.length, "Each vegetable may only be listed once.");

export default async function handler(req, res) {
  const auth = await requireUser({ req, res });
  if (!auth.user) return res.status(auth.status).json({ error: auth.status === 401 ? "Sign in to continue." : "Your account is not linked to an organization." });
  if (!["ADMIN", "RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"].includes(auth.user.role)) return res.status(403).json({ error: "Only restaurant users and admins can edit orders." });
  if (req.method !== "PATCH") return methodNotAllowed(res, "PATCH");
  const parsed = editOrderSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);

  try {
    const where = isRestaurantRole(auth.user.role)
      ? {
        id: req.query.id,
        restaurantId: auth.user.restaurantId,
        ...(auth.user.role === "BRANCH_MANAGER" ? { branchId: auth.user.branchId } : {}),
        ...(auth.user.role === "KITCHEN_MANAGER" ? { kitchenId: auth.user.kitchenId } : {})
      }
      : { id: req.query.id };
    const order = await prisma.order.findFirst({ where, include: { items: true } });
    if (!order) return res.status(404).json({ error: "Order not found." });
    if (["DISPATCHED", "RECEIVED", "CLOSED", "CANCELLED"].includes(order.status)) return badRequest(res, "Orders cannot be edited after dispatch.");
    const productIds = parsed.data.items.map(item => item.productId);
    const products = await prisma.product.findMany({ where: { id: { in: productIds }, active: true }, select: { id: true, name: true, unit: true, emoji: true, categoryId: true } });
    if (products.length !== productIds.length) return badRequest(res, "One or more selected vegetables are unavailable.");
    const productsById = new Map(products.map(product => [product.id, product]));

    const oldItems = new Map(order.items.map(item => [item.productId, item]));
    const vendorSequences = await resolveVendorSequences(
      order.restaurantId,
      order.branchId,
      order.kitchenId,
      products
    );
    if (products.some(product => !vendorSequences.get(product.id)?.length)) {
      return badRequest(res, "One or more vegetables are no longer available from the suppliers assigned to this category.");
    }
    const items = parsed.data.items.map(item => ({
      ...item,
      ...(oldItems.has(item.productId)
        ? {
          productName: oldItems.get(item.productId).productName,
          productUnit: oldItems.get(item.productId).productUnit,
          productEmoji: oldItems.get(item.productId).productEmoji
        }
        : {
          productName: productsById.get(item.productId).name,
          productUnit: productsById.get(item.productId).unit,
          productEmoji: productsById.get(item.productId).emoji
        }),
      vendorId: vendorSequences.get(item.productId)[0],
      vendorPrice: null,
      marginType: null,
      marginValue: null,
      discountType: null,
      discountValue: null,
      unitPrice: null,
      availability: "UNREVIEWED",
      unavailableNote: "",
      dispatchedAt: null
    }));
    await prisma.$transaction(async tx => {
      await tx.orderRevision.create({
        data: {
          orderId: order.id,
          actorId: auth.user.id,
          snapshot: {
            status: order.status,
            items: order.items.map(item => ({
              productId: item.productId,
              productName: item.productName || null,
              productUnit: item.productUnit || null,
              productEmoji: item.productEmoji || null,
              quantity: item.quantity.toString(),
              note: item.note,
              vendorId: item.vendorId,
              vendorPrice: item.vendorPrice?.toString() || null,
              marginType: item.marginType,
              marginValue: item.marginValue?.toString() || null,
              discountType: item.discountType,
              discountValue: item.discountValue?.toString() || null,
              unitPrice: item.unitPrice?.toString() || null,
              availability: item.availability,
              unavailableNote: item.unavailableNote
            }))
          }
        }
      });
      const retainedProductIds = items.map(item => item.productId);
      await tx.orderItem.deleteMany({ where: { orderId: order.id, productId: { notIn: retainedProductIds } } });
      for (const item of items) {
        if (oldItems.has(item.productId)) {
          await tx.orderItem.update({
            where: { id: oldItems.get(item.productId).id },
            data: {
              quantity: item.quantity,
              note: item.note,
              productName: item.productName,
              productUnit: item.productUnit,
              productEmoji: item.productEmoji,
              vendorId: item.vendorId,
              vendorPrice: null,
              marginType: null,
              marginValue: null,
              discountType: null,
              discountValue: null,
              unitPrice: null,
              availability: item.availability,
              unavailableNote: item.unavailableNote,
              dispatchedAt: null
            }
          });
        } else {
          await tx.orderItem.create({ data: { ...item, orderId: order.id } });
        }
      }
      await tx.order.update({
        where: { id: order.id },
        data: {
          status: "PENDING_ASSIGNMENT",
          approvedById: null,
          approvedAt: null,
          assignedVendorId: null
        }
      });
      await recordAudit(tx, { orderId: order.id, actorId: auth.user.id, action: "ORDER_EDITED" });
    }, { maxWait: 5000, timeout: 10000 });
    const notificationSent = await notifyOrderSafely({
      orderId: order.id,
      eventType: "ORDER_EDITED",
      title: "Order updated",
      actorId: auth.user.id,
      audience: ["ADMIN", "RESTAURANT"],
      message: {
        ADMIN: `Order ${order.reference} was updated and needs supplier review.`,
        RESTAURANT: `Your kitchen order ${order.reference} was updated and is awaiting administrator supplier review.`
      }
    });
    return res.status(200).json({ status: "PENDING_ASSIGNMENT", notificationWarning: !notificationSent });
  } catch (error) {
    return serverError(res, error);
  }
}
