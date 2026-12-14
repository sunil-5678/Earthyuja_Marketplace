import { z } from "zod";
import { requireUser, methodNotAllowed } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { syncInheritedCategoryRoutes } from "../../../lib/routing";
import { prisma } from "../../../lib/prisma";

const productFields = {
  name: z.string().trim().min(2).max(80),
  unit: z.string().trim().min(1).max(24),
  emoji: z.string().trim().max(8),
  imageUrl: z.string().url().max(2048).nullable(),
  season: z.string().trim().min(1).max(40),
  active: z.boolean()
};

const createProductSchema = z.object({
  name: productFields.name,
  unit: productFields.unit,
  emoji: productFields.emoji.optional().default(""),
  imageUrl: productFields.imageUrl.optional(),
  season: productFields.season,
  categoryId: z.string().min(1).nullable().optional()
}).strict();

const updateProductSchema = z.object({
  id: z.string().min(1),
  name: productFields.name.optional(),
  unit: productFields.unit.optional(),
  emoji: productFields.emoji.optional(),
  imageUrl: productFields.imageUrl.optional(),
  season: productFields.season.optional(),
  categoryId: z.string().min(1).nullable().optional(),
  active: productFields.active.optional()
}).strict().refine(value => Object.keys(value).some(key => key !== "id"), "Choose at least one field to update.");

function isDuplicateNameError(error) {
  const target = error.meta?.target;
  return error.code === "P2002" && (Array.isArray(target) ? target.includes("name") : String(target || "").includes("name"));
}

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });

  try {
    if (req.method === "GET") {
      const products = await prisma.product.findMany({
        include: { category: true, _count: { select: { orderItems: true, assignments: true } } },
        orderBy: [{ active: "desc" }, { name: "asc" }]
      });
      return res.status(200).json({ products });
    }

    if (req.method === "POST") {
      const parsed = createProductSchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      if (parsed.data.categoryId && !(await prisma.productCategory.findUnique({ where: { id: parsed.data.categoryId }, select: { id: true } }))) {
        return badRequest(res, "Choose an existing product category.");
      }
      const existing = await prisma.product.findFirst({
        where: { name: { equals: parsed.data.name, mode: "insensitive" } },
        select: { id: true }
      });
      if (existing) return badRequest(res, "A product with that name already exists.");

      const product = await prisma.$transaction(async tx => {
        const { categoryId, ...productData } = parsed.data;
        const created = await tx.product.create({ data: { ...productData, categoryId: categoryId || null } });
        if (created.categoryId) await syncInheritedCategoryRoutes(tx, created.categoryId);
        await tx.auditEvent.create({
          data: { actorId: auth.user.id, action: "PRODUCT_CREATED", details: `${created.id}: ${created.name}` }
        });
        return created;
      }, { timeout: 15000 });
      return res.status(201).json({ product });
    }

    if (req.method === "PATCH") {
      const parsed = updateProductSchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      const { id, ...updates } = parsed.data;
      const current = await prisma.product.findUnique({ where: { id } });
      if (!current) return res.status(404).json({ error: "Product not found." });
      if (updates.categoryId && !(await prisma.productCategory.findUnique({ where: { id: updates.categoryId }, select: { id: true } }))) {
        return badRequest(res, "Choose an existing product category.");
      }

      if (updates.name && updates.name.toLowerCase() !== current.name.toLowerCase()) {
        const existing = await prisma.product.findFirst({
          where: { name: { equals: updates.name, mode: "insensitive" }, id: { not: id } },
          select: { id: true }
        });
        if (existing) return badRequest(res, "A vegetable with that name already exists.");
      }

      const product = await prisma.$transaction(async tx => {
        const updated = await tx.product.update({ where: { id }, data: updates });
        if (typeof updates.categoryId !== "undefined" && current.categoryId !== updated.categoryId) {
          if (current.categoryId) await syncInheritedCategoryRoutes(tx, current.categoryId);
          if (updated.categoryId) await syncInheritedCategoryRoutes(tx, updated.categoryId);
        }
        if (updated.categoryId && typeof updates.active === "boolean") {
          await syncInheritedCategoryRoutes(tx, updated.categoryId);
        }
        await tx.auditEvent.create({
          data: {
            actorId: auth.user.id,
            action: updates.active === false ? "PRODUCT_DEACTIVATED" : updates.active === true ? "PRODUCT_ACTIVATED" : "PRODUCT_UPDATED",
            details: `${updated.id}: ${updated.name}`
          }
        });
        return updated;
      }, { timeout: 15000 });
      return res.status(200).json({ product });
    }

    return methodNotAllowed(res, "GET, POST, PATCH");
  } catch (error) {
    if (isDuplicateNameError(error)) return badRequest(res, "A product with that name already exists.");
    return serverError(res, error);
  }
}
