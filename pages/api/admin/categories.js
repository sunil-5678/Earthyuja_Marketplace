import { z } from "zod";
import { badRequest, serverError } from "../../../lib/api";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { syncInheritedCategoryRoutes } from "../../../lib/routing";
import { prisma } from "../../../lib/prisma";

const imageUrlSchema = z.string().url().max(2048);
const emojiSchema = z.string().trim().max(8);

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  try {
    if (req.method === "GET") {
      const [categories, products] = await Promise.all([
        prisma.productCategory.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { products: true } } } }),
        prisma.product.findMany({ include: { category: true }, orderBy: { name: "asc" } })
      ]);
      return res.status(200).json({ categories, products });
    }
    if (req.method === "POST") {
      const parsed = z.object({
        name: z.string().trim().min(2).max(80),
        emoji: emojiSchema.optional().default(""),
        imageUrl: imageUrlSchema.nullable().optional()
      }).strict().safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      const result = await prisma.$transaction(async tx => {
        const category = await tx.productCategory.create({ data: parsed.data });
        const inheritedCount = await syncInheritedCategoryRoutes(tx, category.id);

        await tx.auditEvent.create({
          data: {
            actorId: auth.user.id,
            action: "PRODUCT_CATEGORY_CREATED",
            details: `${category.name}: ${inheritedCount} routes inherited`
          }
        });
        return { category, inheritedCount };
      }, { timeout: 15000 });
      return res.status(201).json(result);
    }
    if (req.method === "PATCH") {
      const categoryUpdateSchema = z.object({
        id: z.string().min(1),
        name: z.string().trim().min(2).max(80).optional(),
        emoji: emojiSchema.optional(),
        imageUrl: imageUrlSchema.nullable().optional()
      }).strict().refine(value => Object.keys(value).some(key => key !== "id"), "Choose a category field to update.");
      const productCategorySchema = z.object({ productId: z.string().min(1), categoryId: z.string().min(1) }).strict();
      const parsed = z.union([categoryUpdateSchema, productCategorySchema]).safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      if ("id" in parsed.data) {
        const category = await prisma.productCategory.findUnique({ where: { id: parsed.data.id }, select: { id: true } });
        if (!category) return res.status(404).json({ error: "Product category not found." });
        const { id, ...updates } = parsed.data;
        const updated = await prisma.$transaction(async tx => {
          const result = await tx.productCategory.update({ where: { id }, data: updates });
          await tx.auditEvent.create({
            data: { actorId: auth.user.id, action: "PRODUCT_CATEGORY_UPDATED", details: `${id}: ${result.name}` }
          });
          return result;
        });
        return res.status(200).json({ category: updated });
      }
      const [product, category] = await Promise.all([
        prisma.product.findUnique({ where: { id: parsed.data.productId } }),
        prisma.productCategory.findUnique({ where: { id: parsed.data.categoryId } })
      ]);
      if (!product || !category) return res.status(404).json({ error: "Choose an existing product and category." });
      await prisma.$transaction(async tx => {
        await tx.product.update({ where: { id: product.id }, data: { categoryId: category.id } });
        if (product.categoryId && product.categoryId !== category.id) {
          await syncInheritedCategoryRoutes(tx, product.categoryId);
        }
        await syncInheritedCategoryRoutes(tx, category.id);
        await tx.auditEvent.create({ data: { actorId: auth.user.id, action: "PRODUCT_CATEGORIZED", details: `${product.id}: ${category.id}` } });
      }, { timeout: 15000 });
      const updated = await prisma.product.findUnique({ where: { id: product.id } });
      return res.status(200).json({ product: updated });
    }
    return methodNotAllowed(res, "GET, POST, PATCH");
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ error: "That category already exists." });
    return serverError(res, error);
  }
}
