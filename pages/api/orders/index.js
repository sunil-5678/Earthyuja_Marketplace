import { randomBytes } from "crypto";
import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { getOrderStatus, mapOrder, resolveVendorId } from "../../../lib/orders";
import { notifyOrderSafely } from "../../../lib/notifications";
import { buildPricedItems, PriceConfigurationError } from "../../../lib/pricing";
import { prisma } from "../../../lib/prisma";
import { isRestaurantRole } from "../../../lib/roles";

const createOrderSchema = z.object({
  kitchenId: z.string().min(1),
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.number().finite().positive().max(100000),
    note: z.string().max(500).optional().default("")
  })).min(1).max(100)
}).strict().refine(value => new Set(value.items.map(item => item.productId)).size === value.items.length, "Each vegetable may only be listed once.");

export default async function handler(req, res) {
  const auth = await requireUser({ req, res });
  if (!auth.user) return res.status(auth.status).json({ error: auth.status === 401 ? "Sign in to continue." : "Your account is not linked to an organization." });
  const user = auth.user;

  if (req.method === "GET") {
    try {
      const where = user.role === "VENDOR"
        ? { status: { not: "PENDING_APPROVAL" }, items: { some: { vendorId: user.vendorId } } }
        : user.role === "KITCHEN_MANAGER"
          ? { restaurantId: user.restaurantId, kitchenId: user.kitchenId }
          : user.role === "BRANCH_MANAGER"
            ? { restaurantId: user.restaurantId, branchId: user.branchId }
            : isRestaurantRole(user.role)
              ? { restaurantId: user.restaurantId }
              : {};
      const orders = await prisma.order.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          restaurant: true,
          branch: true,
          kitchen: true,
          assignedVendor: true,
          items: { include: { product: true, vendor: true }, orderBy: { product: { name: "asc" } } }
        }
      });
      return res.status(200).json({ orders: orders.map(order => mapOrder(order, user.role, user.vendorId)) });
    } catch (error) {
      return serverError(res, error);
    }
  }

  if (req.method === "POST") {
    if (!isRestaurantRole(user.role)) return res.status(403).json({ error: "Only restaurant accounts can submit orders." });
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
    try {
      const kitchen = await prisma.kitchen.findFirst({
        where: {
          id: parsed.data.kitchenId,
          restaurantId: user.restaurantId,
          ...(user.role === "BRANCH_MANAGER" ? { branchId: user.branchId } : {}),
          ...(user.role === "KITCHEN_MANAGER" ? { id: user.kitchenId } : {})
        },
        include: { restaurant: { select: { name: true } }, branch: true }
      });
      if (!kitchen) return res.status(404).json({ error: "Kitchen not found in your restaurant." });
      const branch = kitchen.branch || await prisma.branch.findFirst({
        where: { restaurantId: user.restaurantId, isDefault: true }
      });
      const productIds = parsed.data.items.map(item => item.productId);
      const products = await prisma.product.findMany({ where: { id: { in: productIds }, active: true }, select: { id: true, name: true, unit: true, emoji: true, categoryId: true } });
      if (products.length !== productIds.length) return badRequest(res, "One or more selected vegetables are unavailable.");
      const productsById = new Map(products.map(product => [product.id, product]));
      let orderItems = await Promise.all(parsed.data.items.map(async item => {
        const product = productsById.get(item.productId);
        return {
          productId: item.productId,
          productName: product.name,
          productUnit: product.unit,
          productEmoji: product.emoji,
          quantity: item.quantity,
          note: item.note,
          vendorId: await resolveVendorId(user.restaurantId, branch?.id || null, kitchen.id, item.productId, product.categoryId)
        };
      }));
      const allHaveVendors = orderItems.every(item => item.vendorId);
      let pricesReady = false;
      if (branch?.id && allHaveVendors) {
        try {
          const pricedGroups = await Promise.all([...new Set(orderItems.map(item => item.vendorId))].map(async vendorId => {
            const group = orderItems.filter(item => item.vendorId === vendorId);
            return buildPricedItems({ restaurantId: user.restaurantId, branchId: branch.id, vendorId, items: group });
          }));
          orderItems = pricedGroups.flat();
          pricesReady = true;
        } catch (error) {
          if (!(error instanceof PriceConfigurationError)) throw error;
          orderItems = orderItems.map(({ vendorId, ...item }) => item);
        }
      }
      const status = !allHaveVendors || (branch?.id && !pricesReady)
        ? "PENDING_ASSIGNMENT"
        : branch?.id ? "PENDING_APPROVAL" : "ASSIGNED";
      const assignedVendorIds = [...new Set(orderItems.map(item => item.vendorId).filter(Boolean))];
      const order = await prisma.order.create({
        data: {
          reference: `FW-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`,
          restaurantId: user.restaurantId,
          branchId: branch?.id || null,
          kitchenId: kitchen.id,
          createdById: user.id,
          status,
          assignedVendorId: pricesReady && assignedVendorIds.length === 1
            ? assignedVendorIds[0]
            : !branch?.id && assignedVendorIds.length === 1 && orderItems.every(item => item.vendorId === assignedVendorIds[0])
              ? assignedVendorIds[0]
              : null,
          items: { create: orderItems },
          auditEvents: { create: { actorId: user.id, action: "ORDER_CREATED" } }
        }
      });
      const notificationSent = await notifyOrderSafely({
        orderId: order.id,
        eventType: "ORDER_CREATED",
        title: "New kitchen order",
        actorId: user.id,
        audience: branch?.id ? ["ADMIN", "RESTAURANT"] : ["ADMIN", "RESTAURANT", "VENDOR"],
        message: {
          ADMIN: `${order.reference} from ${kitchen.name} at ${kitchen.restaurant.name} is ready for review${status === "PENDING_ASSIGNMENT" ? " and needs vendor assignment or pricing" : status === "PENDING_APPROVAL" ? " and is awaiting restaurant approval" : ""}.`,
          RESTAURANT: status === "PENDING_ASSIGNMENT"
            ? `Order ${order.reference} was submitted and is waiting for vendor assignment or pricing.`
            : status === "PENDING_APPROVAL"
              ? `Order ${order.reference} was submitted with a price quote for your review.`
              : `Order ${order.reference} was submitted.`,
          VENDOR: `Order ${order.reference} has been assigned to your account. Open Orders to review the requested vegetables.`
        }
      });
      return res.status(201).json({ id: order.id, reference: order.reference, status: order.status, notificationWarning: !notificationSent });
    } catch (error) {
      return serverError(res, error);
    }
  }

  return methodNotAllowed(res, "GET, POST");
}
