import { prisma } from "./prisma";
import { canSeeRestaurantPrices } from "./roles";

export async function resolveVendorId(restaurantId, branchId, kitchenId, productId, categoryId) {
  const assignments = await prisma.vendorAssignment.findMany({
    where: {
      restaurantId,
      AND: [
        { OR: [{ branchId }, { branchId: null }] },
        { OR: [{ kitchenId }, { kitchenId: null }] },
        { OR: [{ categoryId }, { categoryId: null }] },
        { OR: [{ productId }, { productId: null }] }
      ]
    },
    select: { branchId: true, kitchenId: true, categoryId: true, productId: true, vendorId: true }
  });
  assignments.sort((left, right) =>
    Number(Boolean(right.productId)) - Number(Boolean(left.productId)) ||
    Number(Boolean(right.kitchenId)) - Number(Boolean(left.kitchenId)) ||
    Number(Boolean(right.branchId)) - Number(Boolean(left.branchId)) ||
    Number(Boolean(right.categoryId)) - Number(Boolean(left.categoryId))
  );
  return assignments[0]?.vendorId || null;
}

export function getOrderStatus(items) {
  if (items.some(item => !item.vendorId)) return "PENDING_ASSIGNMENT";
  if (items.some(item => item.availability === "UNAVAILABLE")) return "AVAILABILITY_REPORTED";
  return "ASSIGNED";
}

export function mapOrder(order, role, viewerId) {
  const items = role === "VENDOR"
    ? order.items.filter(item => item.vendorId === viewerId)
    : order.items;
  const mapped = {
    id: order.id,
    reference: order.reference,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    kitchenId: role === "VENDOR" ? undefined : order.kitchenId,
    items: items.map(item => ({
      id: item.id,
      productId: item.productId,
      product: {
        ...item.product,
        name: item.productName || item.product.name,
        unit: item.productUnit || item.product.unit,
        emoji: item.productEmoji || item.product.emoji
      },
      quantity: Number(item.quantity),
      note: item.note,
      availability: item.availability,
      unavailableNote: item.unavailableNote,
      ...(canSeeRestaurantPrices(role) ? {
        unitPrice: item.unitPrice === null ? null : Number(item.unitPrice),
        lineTotal: item.unitPrice === null ? null : Number(item.unitPrice) * Number(item.quantity)
      } : {}),
      vendorId: role === "ADMIN" ? item.vendorId : undefined,
      vendorName: role === "ADMIN" ? item.vendor?.name || "Unassigned" : undefined
    }))
  };
  if (role === "ADMIN") {
    mapped.restaurant = order.restaurant;
    mapped.branch = order.branch;
    mapped.kitchen = order.kitchen;
    mapped.assignedVendorId = order.assignedVendorId;
    mapped.vendorName = order.assignedVendor?.name || "Multiple vendors / unassigned";
    mapped.total = mapped.items.every(item => item.lineTotal !== null)
      ? mapped.items.reduce((sum, item) => sum + item.lineTotal, 0)
      : null;
  } else if (["RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"].includes(role)) {
    mapped.kitchen = order.kitchen.name;
    if (canSeeRestaurantPrices(role)) {
      mapped.restaurant = order.restaurant;
      mapped.branch = order.branch;
      mapped.total = mapped.items.every(item => item.lineTotal !== null)
        ? mapped.items.reduce((sum, item) => sum + item.lineTotal, 0)
        : null;
    }
  }
  return mapped;
}

export async function recordAudit(tx, { orderId, actorId, action, details = "" }) {
  await tx.auditEvent.create({ data: { orderId, actorId, action, details } });
}
