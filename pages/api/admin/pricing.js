import { z } from "zod";
import { badRequest, serverError } from "../../../lib/api";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { prisma } from "../../../lib/prisma";

const scopeFields = {
  categoryId: z.string().min(1).nullable(),
  productId: z.string().min(1).nullable()
};

const marginSchema = z.object({
  type: z.literal("vendorMargin"),
  vendorId: z.string().min(1),
  ...scopeFields,
  marginType: z.enum(["FIXED", "PERCENTAGE"]),
  marginValue: z.number().finite().min(0).max(10000000)
}).strict()
  .refine(value => !(value.categoryId && value.productId), "Choose a category or product, not both.")
  .refine(value => value.marginType !== "PERCENTAGE" || value.marginValue <= 100, "Percentage values cannot exceed 100.");

const discountSchema = z.object({
  type: z.literal("discount"),
  restaurantId: z.string().min(1),
  branchId: z.string().min(1).nullable(),
  ...scopeFields,
  discountType: z.enum(["FIXED", "PERCENTAGE"]),
  discountValue: z.number().finite().min(0).max(10000000)
}).strict()
  .refine(value => !(value.categoryId && value.productId), "Choose a category or product, not both.")
  .refine(value => value.discountType !== "PERCENTAGE" || value.discountValue <= 100, "Percentage values cannot exceed 100.");

const pricingSchema = z.discriminatedUnion("type", [marginSchema, discountSchema]);

function isDuplicateRule(error) {
  return error.code === "P2002";
}

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  try {
    if (req.method === "GET") {
      const [branches, categories, products, restaurants, vendors, rules, margins] = await Promise.all([
        prisma.branch.findMany({ include: { restaurant: { select: { id: true, name: true } } }, orderBy: [{ restaurant: { name: "asc" } }, { name: "asc" }] }),
        prisma.productCategory.findMany({ orderBy: { name: "asc" } }),
        prisma.product.findMany({ where: { active: true }, include: { category: true }, orderBy: { name: "asc" } }),
        prisma.restaurant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
        prisma.vendor.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
        prisma.priceRule.findMany({ include: { branch: { include: { restaurant: true } }, restaurant: true, category: true, product: true }, orderBy: { createdAt: "desc" } }),
        prisma.vendorMargin.findMany({ include: { vendor: true, category: true, product: true }, orderBy: { createdAt: "desc" } })
      ]);
      return res.status(200).json({
        branches,
        categories,
        products,
        restaurants,
        vendors,
        rules: rules.map(rule => ({
          ...rule,
          restaurant: rule.restaurant || rule.branch?.restaurant || null,
          marginValue: Number(rule.marginValue),
          discountValue: Number(rule.discountValue)
        })),
        margins: margins.map(rule => ({ ...rule, marginValue: Number(rule.marginValue) }))
      });
    }

    if (req.method !== "POST") return methodNotAllowed(res, "GET, POST");
    const parsed = pricingSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);

    if (parsed.data.type === "vendorMargin") {
      const data = parsed.data;
      const [vendor, category, product] = await Promise.all([
        prisma.vendor.findUnique({ where: { id: data.vendorId }, select: { id: true } }),
        data.categoryId ? prisma.productCategory.findUnique({ where: { id: data.categoryId }, select: { id: true } }) : null,
        data.productId ? prisma.product.findUnique({ where: { id: data.productId }, select: { id: true } }) : null
      ]);
      if (!vendor || (data.categoryId && !category) || (data.productId && !product)) {
        return badRequest(res, "Choose an existing vendor and category or product.");
      }
      const existing = await prisma.vendorMargin.findFirst({
        where: { vendorId: data.vendorId, categoryId: data.categoryId, productId: data.productId }
      });
      const values = { marginType: data.marginType, marginValue: data.marginValue };
      const rule = existing
        ? await prisma.vendorMargin.update({ where: { id: existing.id }, data: values })
        : await prisma.vendorMargin.create({
          data: {
            vendorId: data.vendorId,
            categoryId: data.categoryId,
            productId: data.productId,
            ...values
          }
        });
      await prisma.auditEvent.create({
        data: { actorId: auth.user.id, action: "VENDOR_MARGIN_SAVED", details: `${data.vendorId}:${data.categoryId || data.productId || "default"}` }
      });
      return res.status(existing ? 200 : 201).json({ margin: { ...rule, marginValue: Number(rule.marginValue) } });
    }

    const data = parsed.data;
    const [restaurant, branch, category, product] = await Promise.all([
      prisma.restaurant.findUnique({ where: { id: data.restaurantId }, select: { id: true } }),
      data.branchId ? prisma.branch.findUnique({ where: { id: data.branchId }, select: { id: true, restaurantId: true } }) : null,
      data.categoryId ? prisma.productCategory.findUnique({ where: { id: data.categoryId }, select: { id: true } }) : null,
      data.productId ? prisma.product.findUnique({ where: { id: data.productId }, select: { id: true } }) : null
    ]);
    if (!restaurant || (data.branchId && (!branch || branch.restaurantId !== restaurant.id))) {
      return badRequest(res, "Choose a restaurant and a branch belonging to it.");
    }
    if ((data.categoryId && !category) || (data.productId && !product)) {
      return badRequest(res, "Choose an existing category or product.");
    }
    const ruleScope = {
      branchId: data.branchId,
      categoryId: data.categoryId,
      productId: data.productId,
      ...(data.branchId ? {} : { restaurantId: data.restaurantId })
    };
    const existing = await prisma.priceRule.findFirst({ where: ruleScope });
    const values = {
      restaurantId: data.restaurantId,
      branchId: data.branchId,
      categoryId: data.categoryId,
      productId: data.productId,
      discountType: data.discountType,
      discountValue: data.discountValue
    };
    const rule = existing
      ? await prisma.priceRule.update({ where: { id: existing.id }, data: values })
      : await prisma.priceRule.create({ data: { ...values, marginType: "FIXED", marginValue: 0 } });
    await prisma.auditEvent.create({
      data: { actorId: auth.user.id, action: "RESTAURANT_DISCOUNT_SAVED", details: `${data.restaurantId}:${data.branchId || "restaurant"}:${data.categoryId || data.productId || "default"}` }
    });
    return res.status(existing ? 200 : 201).json({ rule: { ...rule, discountValue: Number(rule.discountValue) } });
  } catch (error) {
    if (isDuplicateRule(error)) return res.status(409).json({ error: "A pricing rule already exists for that scope." });
    return serverError(res, error);
  }
}
