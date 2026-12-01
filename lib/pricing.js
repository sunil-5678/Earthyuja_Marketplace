import { prisma } from "./prisma";

export class PriceConfigurationError extends Error {}

export function calculateUnitPrice(vendorPrice, rule) {
  const base = Number(vendorPrice);
  const margin = Number(rule.marginValue);
  const discount = Number(rule.discountValue);
  const marginAmount = rule.marginType === "PERCENTAGE" ? base * margin / 100 : margin;
  const discountAmount = rule.discountType === "PERCENTAGE" ? base * discount / 100 : discount;
  const unitPrice = Math.round((base + marginAmount - discountAmount + Number.EPSILON) * 100) / 100;
  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    throw new Error("The configured margin and discount produce an invalid price.");
  }
  return {
    vendorPrice: Math.round(base * 100) / 100,
    marginType: rule.marginType,
    marginValue: margin,
    discountType: rule.discountType,
    discountValue: discount,
    unitPrice
  };
}

export function selectPriceRule(rules, productId, categoryId) {
  return rules.find(rule => rule.productId === productId)
    || rules.find(rule => rule.categoryId && rule.categoryId === categoryId && !rule.productId)
    || rules.find(rule => !rule.categoryId && !rule.productId)
    || null;
}

export async function buildPricedItems({ branchId, vendorId, items }) {
  const productIds = items.map(item => item.productId);
  const [offers, rules] = await Promise.all([
    prisma.vendorProduct.findMany({
      where: { vendorId, productId: { in: productIds }, active: true },
      include: { product: { include: { category: true } } }
    }),
    prisma.priceRule.findMany({ where: { branchId } })
  ]);
  const offerByProduct = new Map(offers.map(offer => [offer.productId, offer]));

  return items.map(item => {
    const offer = offerByProduct.get(item.productId);
    if (!offer) throw new PriceConfigurationError(`${item.productName || item.productId} is not in this vendor's active price list.`);
    const rule = selectPriceRule(rules, item.productId, offer.product.categoryId);
    if (!rule) throw new PriceConfigurationError(`Admin pricing is not configured for ${offer.product.name} in this branch.`);
    return {
      ...item,
      vendorId,
      vendorPrice: Number(offer.price),
      ...calculateUnitPrice(offer.price, rule)
    };
  });
}
