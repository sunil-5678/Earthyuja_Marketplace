export async function syncInheritedCategoryRoutes(tx, categoryId) {
  const [category, products, others] = await Promise.all([
    tx.productCategory.findUnique({ where: { id: categoryId }, select: { id: true, name: true } }),
    tx.product.findMany({
      where: { categoryId, active: true },
      select: { id: true }
    }),
    tx.productCategory.findFirst({
      where: { name: { equals: "Others", mode: "insensitive" } },
      select: { id: true }
    })
  ]);
  if (!category) throw new Error(`Cannot sync routing for missing category ${categoryId}.`);

  const [existingCategoryRoutes, sources] = await Promise.all([
    tx.vendorAssignment.findMany({
      where: { categoryId, productId: null },
      select: { id: true, restaurantId: true, branchId: true, kitchenId: true, vendorId: true, inherited: true }
    }),
    tx.vendorAssignment.findMany({
      where: {
        productId: null,
        OR: [{ categoryId: null }, ...(others ? [{ categoryId: others.id }] : [])]
      },
      select: { restaurantId: true, branchId: true, kitchenId: true, categoryId: true, vendorId: true, priority: true }
    })
  ]);

  const othersScopes = new Set(sources
    .filter(source => source.categoryId === others?.id)
    .map(scopeKey));
  const eligibleSources = sources.filter(source =>
    source.categoryId === others?.id
    || !othersScopes.has(scopeKey(source))
  );

  const productIds = products.map(product => product.id);
  const vendorIds = [...new Set([
    ...existingCategoryRoutes.map(route => route.vendorId),
    ...eligibleSources.map(source => source.vendorId)
  ])];
  const offers = products.length && vendorIds.length
    ? await tx.vendorProduct.findMany({
      where: {
        vendorId: { in: vendorIds },
        productId: { in: productIds },
        active: true
      },
      select: { vendorId: true, productId: true }
    })
    : [];
  const offeredProducts = new Map();
  for (const offer of offers) {
    if (!offeredProducts.has(offer.vendorId)) offeredProducts.set(offer.vendorId, new Set());
    offeredProducts.get(offer.vendorId).add(offer.productId);
  }

  const inheritedRoutesToDelete = existingCategoryRoutes.filter(route =>
    route.inherited && products.length > 0 && !offeredProducts.get(route.vendorId)?.size
  );
  const inheritedIds = new Set(inheritedRoutesToDelete.map(route => route.id));
  if (inheritedIds.size) {
    await tx.vendorAssignment.deleteMany({ where: { id: { in: [...inheritedIds] } } });
  }

  const existingScopes = new Set(existingCategoryRoutes
    .filter(route => !inheritedIds.has(route.id))
    .map(scopeKey));
  const routesToCreate = [];
  for (const source of eligibleSources) {
    if (products.length && !offeredProducts.get(source.vendorId)?.size) continue;
    const key = scopeKey(source);
    if (existingScopes.has(key)) continue;
    existingScopes.add(key);
    routesToCreate.push({
      restaurantId: source.restaurantId,
      branchId: source.branchId,
      kitchenId: source.kitchenId,
      categoryId,
      vendorId: source.vendorId,
      priority: source.priority,
      inherited: true
    });
  }
  if (!routesToCreate.length) return 0;

  const created = await tx.vendorAssignment.createMany({ data: routesToCreate });
  return created.count;
}

function scopeKey(route) {
  return JSON.stringify([route.restaurantId, route.branchId, route.kitchenId]);
}
