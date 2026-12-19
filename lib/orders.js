import { prisma } from "./prisma";
import { canSeeRestaurantPrices } from "./roles";

export async function resolveVendorSequences(
  restaurantId,
  branchId,
  kitchenId,
  products,
  { includeAllBranches = false, includeAllKitchens = false } = {}
) {
  const productIds = products.map(product => product.id);
  if (!productIds.length) return new Map();
  const categoryIds = [...new Set(products.map(product => product.categoryId).filter(Boolean))];
  const scopeFilters = [];
  if (!includeAllBranches) {
    scopeFilters.push({ OR: branchId ? [{ branchId }, { branchId: null }] : [{ branchId: null }] });
  }
  if (!includeAllKitchens) {
    scopeFilters.push({ OR: kitchenId ? [{ kitchenId }, { kitchenId: null }] : [{ kitchenId: null }] });
  }
  const assignments = await prisma.vendorAssignment.findMany({
    where: {
      restaurantId,
      ...(scopeFilters.length ? { AND: scopeFilters } : {}),
      OR: [
        { productId: { in: productIds } },
        ...(categoryIds.length ? [{ categoryId: { in: categoryIds }, productId: null }] : [])
      ]
    },
    select: { branchId: true, kitchenId: true, categoryId: true, productId: true, vendorId: true, priority: true, inherited: true, createdAt: true }
  });
  const visibilityRules = categoryIds.length
    ? await prisma.categoryVisibility.findMany({
      where: {
        restaurantId,
        categoryId: { in: categoryIds },
        ...(scopeFilters.length ? { AND: scopeFilters } : {})
      },
      select: { branchId: true, kitchenId: true, categoryId: true, enabled: true, updatedAt: true }
    })
    : [];
  const vendorIds = [...new Set(assignments.map(assignment => assignment.vendorId))];
  const offers = vendorIds.length
    ? await prisma.vendorProduct.findMany({
      where: { vendorId: { in: vendorIds }, productId: { in: productIds }, active: true },
      select: { vendorId: true, productId: true }
    })
    : [];
  const offersByProduct = new Map();
  for (const offer of offers) {
    if (!offersByProduct.has(offer.productId)) offersByProduct.set(offer.productId, new Set());
    offersByProduct.get(offer.productId).add(offer.vendorId);
  }

  const compareAssignments = (left, right) =>
    Number(Boolean(right.kitchenId)) - Number(Boolean(left.kitchenId)) ||
    Number(Boolean(right.branchId)) - Number(Boolean(left.branchId)) ||
    left.priority - right.priority ||
    left.createdAt.getTime() - right.createdAt.getTime();
  function firstEligibleScope(routes, availableVendors) {
    const ordered = routes
      .filter(route => availableVendors.has(route.vendorId))
      .sort(compareAssignments);
    if (!ordered.length) return [];
    const first = ordered[0];
    return [...new Set(ordered
      .filter(route => route.branchId === first.branchId && route.kitchenId === first.kitchenId)
      .map(route => route.vendorId))];
  }

  return new Map(products.map(product => {
    const availableVendors = offersByProduct.get(product.id) || new Set();
    const allCategoryRoutes = assignments.filter(route => route.categoryId === product.categoryId && !route.productId);
    const categoryRoutes = allCategoryRoutes;
    const categoryRules = visibilityRules.filter(rule => rule.categoryId === product.categoryId);
    const categoryVisible = !categoryRules.length
      ? allCategoryRoutes.some(route => !route.inherited)
      : (includeAllBranches || includeAllKitchens
        ? categoryRules.some(rule => rule.enabled)
        : categoryRules.sort((left, right) =>
          Number(Boolean(right.kitchenId)) - Number(Boolean(left.kitchenId)) ||
          Number(Boolean(right.branchId)) - Number(Boolean(left.branchId)) ||
          right.updatedAt.getTime() - left.updatedAt.getTime()
        )[0].enabled);
    const categorySequence = firstEligibleScope(categoryRoutes, availableVendors);
    const productSequence = firstEligibleScope(
      assignments.filter(route => route.productId === product.id),
      availableVendors
    );
    const categoryEnabled = categoryRoutes.length > 0;
    return [product.id, categoryVisible && categoryEnabled
      ? (productSequence.length ? productSequence : categorySequence)
      : []];
  }));
}

export function mapOrder(order, role, viewerId) {
  const items = role === "VENDOR"
    ? order.items.filter(item => item.vendorId === viewerId)
    : order.items;
  const vendorItemsDispatched = role === "VENDOR"
    && items.some(item => item.dispatchedAt)
    && items.every(item => item.availability === "UNAVAILABLE" || item.dispatchedAt);
  const status = vendorItemsDispatched
    && ["ASSIGNED", "REASSIGNED", "PARTIALLY_AVAILABLE", "AVAILABILITY_REPORTED"].includes(order.status)
    ? "DISPATCHED"
    : order.status;
  const mapped = {
    id: order.id,
    reference: order.reference,
    status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    kitchenId: role === "VENDOR" ? undefined : order.kitchenId,
    availabilityDecisionPending: role === "VENDOR" && order.items.some(item =>
      item.availability === "UNAVAILABLE" && item.vendorId
    ),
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
      dispatchedAt: item.dispatchedAt,
      sourceSeparately: ["RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"].includes(role)
        && item.availability === "UNAVAILABLE"
        && !item.vendorId,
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
