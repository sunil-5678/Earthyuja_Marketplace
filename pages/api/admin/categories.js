import { z } from "zod";
import { badRequest, serverError } from "../../../lib/api";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { prisma } from "../../../lib/prisma";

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
      const parsed = z.object({ name: z.string().trim().min(2).max(80) }).strict().safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      const category = await prisma.productCategory.create({ data: parsed.data });
      await prisma.auditEvent.create({ data: { actorId: auth.user.id, action: "PRODUCT_CATEGORY_CREATED", details: category.name } });
      return res.status(201).json({ category });
    }
    if (req.method === "PATCH") {
      const parsed = z.object({ productId: z.string().min(1), categoryId: z.string().min(1) }).strict().safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      const [product, category] = await Promise.all([
        prisma.product.findUnique({ where: { id: parsed.data.productId } }),
        prisma.productCategory.findUnique({ where: { id: parsed.data.categoryId } })
      ]);
      if (!product || !category) return res.status(404).json({ error: "Choose an existing product and category." });
      const updated = await prisma.product.update({ where: { id: product.id }, data: { categoryId: category.id } });
      await prisma.auditEvent.create({ data: { actorId: auth.user.id, action: "PRODUCT_CATEGORIZED", details: `${product.id}: ${category.id}` } });
      return res.status(200).json({ product: updated });
    }
    return methodNotAllowed(res, "GET, POST, PATCH");
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ error: "That category already exists." });
    return serverError(res, error);
  }
}
