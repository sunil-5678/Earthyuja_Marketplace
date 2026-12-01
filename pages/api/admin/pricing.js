import { z } from "zod";
import { badRequest, serverError } from "../../../lib/api";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { prisma } from "../../../lib/prisma";

const ruleSchema = z.object({
  branchId: z.string().min(1),
  categoryId: z.string().min(1).nullable(),
  productId: z.string().min(1).nullable(),
  marginType: z.enum(["FIXED", "PERCENTAGE"]),
  marginValue: z.number().finite().min(0).max(10000000),
  discountType: z.enum(["FIXED", "PERCENTAGE"]),
  discountValue: z.number().finite().min(0).max(10000000)
}).strict().refine(value => !(value.categoryId && value.productId), "Create a rule for either a category or a product, not both.")
  .refine(value => (value.marginType !== "PERCENTAGE" || value.marginValue <= 100) && (value.discountType !== "PERCENTAGE" || value.discountValue <= 100), "Percentage values cannot exceed 100.");

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  try {
    if (req.method === "GET") {
      const [branches, categories, products, rules] = await Promise.all([
        prisma.branch.findMany({ include: { restaurant: { select: { id: true, name: true } } }, orderBy: [{ restaurant: { name: "asc" } }, { name: "asc" }] }),
        prisma.productCategory.findMany({ orderBy: { name: "asc" } }),
        prisma.product.findMany({ where: { active: true }, include: { category: true }, orderBy: { name: "asc" } }),
        prisma.priceRule.findMany({ include: { branch: { include: { restaurant: true } }, category: true, product: true }, orderBy: { createdAt: "desc" } })
      ]);
      return res.status(200).json({ branches, categories, products, rules: rules.map(rule => ({
        ...rule,
        marginValue: Number(rule.marginValue),
        discountValue: Number(rule.discountValue)
      })) });
    }
    if (req.method !== "POST") return methodNotAllowed(res, "GET, POST");
    const parsed = ruleSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
    const data = parsed.data;
    const [branch, category, product] = await Promise.all([
      prisma.branch.findUnique({ where: { id: data.branchId }, select: { id: true } }),
      data.categoryId ? prisma.productCategory.findUnique({ where: { id: data.categoryId }, select: { id: true } }) : null,
      data.productId ? prisma.product.findUnique({ where: { id: data.productId }, select: { id: true } }) : null
    ]);
    if (!branch || (data.categoryId && !category) || (data.productId && !product)) return badRequest(res, "Choose an existing branch and catalog item.");
    const existing = await prisma.priceRule.findFirst({
      where: { branchId: data.branchId, categoryId: data.categoryId, productId: data.productId }
    });
    const rule = existing
      ? await prisma.priceRule.update({ where: { id: existing.id }, data })
      : await prisma.priceRule.create({ data });
    await prisma.auditEvent.create({
      data: { actorId: auth.user.id, action: "BRANCH_PRICE_RULE_SAVED", details: `${data.branchId}:${data.categoryId || data.productId || "default"}` }
    });
    return res.status(existing ? 200 : 201).json({ rule: { ...rule, marginValue: Number(rule.marginValue), discountValue: Number(rule.discountValue) } });
  } catch (error) {
    return serverError(res, error);
  }
}
