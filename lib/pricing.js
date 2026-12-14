import { prisma } from "./prisma";

export class PriceConfigurationError extends Error {}

function valueFor(rule, field) {
  return rule ? Number(rule[`${field}Value`]) : 0;
}

export function calculateUnitPrice(vendorPrice, marginRule, discountRule) {
  const base = Number(vendorPrice);
  const marginType = marginRule?.marginType || "FIXED";
  const margin = valueFor(marginRule, "margin");
  const discountType = discountRule?.discountType || "FIXED";
  const discount = valueFor(discountRule, "discount");
  const marginAmount = marginType === "PERCENTAGE" ? base * margin / 100 : margin;
  const discountAmount = discountType === "PERCENTAGE" ? base * discount / 100 : discount;
  const unitPrice = Math.round((base + marginAmount - discountAmount + Number.EPSILON) * 100) / 100;
  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    throw new Error("The configured margin and discount produce an invalid price.");
  }
  return {
    vendorPrice: Math.round(base * 100) / 100,
    marginType,
    marginValue: margin,
    discountType,
    discountValue: discount,
    unitPrice
  };
}

function selectScopedRule(rules, productId, categoryId) {
  return rules.find(rule => rule.productId === productId)
    || rules.find(rule => rule.categoryId && rule.categoryId === categoryId && !rule.productId)
    || rules.find(rule => !rule.categoryId && !rule.productId)
    || null;
}

function selectDiscountRule(rules, restaurantId, branchId, productId, categoryId) {
  const branchRule = branchId
    ? selectScopedRule(rules.filter(rule => rule.branchId === branchId), productId, categoryId)
    : null;
  if (branchRule) return branchRule;
  return selectScopedRule(rules.filter(rule =>
    rule.branchId === null && rule.restaurantId === restaurantId
  ), productId, categoryId);
}

export async function buildPricedItems({ restaurantId, branchId, vendorId, items }) {
  const productIds = items.map(item => item.productId);
  const [offers, margins, discounts] = await Promise.all([
    prisma.vendorProduct.findMany({
      where: { vendorId, productId: { in: productIds }, active: true },
      include: { product: { include: { category: true } } }
    }),
    prisma.vendorMargin.findMany({
      where: {
        vendorId,
        OR: [
          { productId: { in: productIds } },
          { categoryId: { not: null } },
          { productId: null, categoryId: null }
        ]
      }
    }),
    prisma.priceRule.findMany({
      where: {
        OR: [
          { restaurantId },
          ...(branchId ? [{ branchId }] : [])
        ]
      }
    })
  ]);
  const offerByProduct = new Map(offers.map(offer => [offer.productId, offer]));

  return items.map(item => {
    const offer = offerByProduct.get(item.productId);
    if (!offer) throw new PriceConfigurationError(`${item.productName || item.productId} is not in this vendor's active price list.`);
    const marginRule = selectScopedRule(margins, item.productId, offer.product.categoryId);
    if (!marginRule) throw new PriceConfigurationError(`Vendor margin is not configured for ${offer.product.name}.`);
    const discountRule = selectDiscountRule(
      discounts,
      restaurantId,
      branchId,
      item.productId,
      offer.product.categoryId
    );
    return {
      ...item,
      vendorId,
      ...calculateUnitPrice(offer.price, marginRule, discountRule)
    };
  });
}
