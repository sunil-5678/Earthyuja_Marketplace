import { z } from "zod";
import { requireUser, methodNotAllowed } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { prisma } from "../../../lib/prisma";

const assignmentSchema = z.object({
  restaurantId: z.string().min(1),
  branchId: z.string().nullable().optional(),
  kitchenId: z.string().nullable().optional(),
  categoryId: z.string().nullable().optional(),
  productId: z.string().nullable().optional(),
  productIds: z.array(z.string().min(1)).min(1).max(100).optional(),
  vendorId: z.string().min(1)
}).strict().refine(
  value => !(value.categoryId && (value.productId || value.productIds?.length))
    && !(value.productId && value.productIds?.length)
    && (!value.productIds?.length || new Set(value.productIds).size === value.productIds.length),
  "Choose a category or product override, and do not repeat products."
);

const categorySchema = z.object({
  restaurantId: z.string().min(1),
  branchId: z.string().nullable().optional(),
  kitchenId: z.string().nullable().optional(),
  categoryId: z.string().min(1),
  vendorIds: z.array(z.string().min(1)).max(50),
  enabled: z.boolean()
}).strict().refine(
  value => new Set(value.vendorIds).size === value.vendorIds.length,
  "A supplier can only appear once in a category sequence."
);

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  try {
    if (req.method === "GET") {
      const assignments = await prisma.vendorAssignment.findMany({
        include: { restaurant: true, branch: true, kitchen: true, category: true, product: true, vendor: true },
        orderBy: [{ restaurant: { name: "asc" } }, { createdAt: "desc" }]
      });
      const visibility = await prisma.categoryVisibility.findMany();
      return res.status(200).json({ assignments, visibility });
    }
    if (req.method === "POST") {
      const categoryParsed = categorySchema.safeParse(req.body);
      if (categoryParsed.success) {
        const { restaurantId, branchId = null, kitchenId = null, categoryId, vendorIds, enabled } = categoryParsed.data;
        const [restaurant, branch, kitchen, category, vendors] = await Promise.all([
          prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true } }),
          branchId ? prisma.branch.findUnique({ where: { id: branchId }, select: { id: true, restaurantId: true } }) : null,
          kitchenId ? prisma.kitchen.findUnique({ where: { id: kitchenId }, select: { id: true, restaurantId: true, branchId: true } }) : null,
          prisma.productCategory.findUnique({ where: { id: categoryId }, select: { id: true } }),
          vendorIds.length ? prisma.vendor.findMany({ where: { id: { in: vendorIds } }, select: { id: true } }) : []
        ]);
        if (!restaurant || !category || vendors.length !== vendorIds.length) {
          return badRequest(res, "Choose an existing restaurant, category, and suppliers.");
        }
        if (branchId && (!branch || branch.restaurantId !== restaurantId)) {
          return badRequest(res, "The selected branch does not belong to this restaurant.");
        }
        if (kitchenId && (!kitchen || kitchen.restaurantId !== restaurantId || (branchId && kitchen.branchId !== branchId))) {
          return badRequest(res, "The selected kitchen does not belong to this restaurant and branch.");
        }

        const saved = await prisma.$transaction(async tx => {
          const current = await tx.vendorAssignment.findMany({
            where: { restaurantId, branchId, kitchenId, categoryId, productId: null }
          });
          const selectedVendorIds = new Set(vendorIds);
          const removedIds = current.filter(item => !selectedVendorIds.has(item.vendorId)).map(item => item.id);
          if (removedIds.length) await tx.vendorAssignment.deleteMany({ where: { id: { in: removedIds } } });

          for (const [priority, vendorId] of vendorIds.entries()) {
            const existing = current.find(item => item.vendorId === vendorId);
            if (existing) {
              await tx.vendorAssignment.update({
                where: { id: existing.id },
                data: { priority, inherited: false }
              });
            } else {
              await tx.vendorAssignment.create({
                data: {
                  restaurantId,
                  branchId,
                  kitchenId,
                  categoryId,
                  productId: null,
                  vendorId,
                  priority
                }
              });
            }
          }

          const existingVisibility = await tx.categoryVisibility.findFirst({
            where: { restaurantId, branchId, kitchenId, categoryId }
          });
          const visibility = existingVisibility
            ? await tx.categoryVisibility.update({ where: { id: existingVisibility.id }, data: { enabled } })
            : await tx.categoryVisibility.create({ data: { restaurantId, branchId, kitchenId, categoryId, enabled } });
          return { visibility };
        }, { maxWait: 10000, timeout: 30000 });
        return res.status(200).json(saved);
      }

      const parsed = assignmentSchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      const {
        restaurantId,
        branchId = null,
        kitchenId = null,
        categoryId = null,
        productId = null,
        productIds: requestedProductIds,
        vendorId
      } = parsed.data;
      const productIds = requestedProductIds || (productId ? [productId] : []);
      const [restaurant, vendor, branch, kitchen, category, products] = await Promise.all([
        prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true } }),
        prisma.vendor.findUnique({ where: { id: vendorId }, select: { id: true } }),
        branchId ? prisma.branch.findUnique({ where: { id: branchId }, select: { id: true, restaurantId: true } }) : null,
        kitchenId ? prisma.kitchen.findUnique({ where: { id: kitchenId }, select: { id: true, restaurantId: true } }) : null,
        categoryId ? prisma.productCategory.findUnique({ where: { id: categoryId }, select: { id: true } }) : null,
        productIds.length
          ? prisma.product.findMany({ where: { id: { in: productIds }, active: true }, select: { id: true } })
          : Promise.resolve([])
      ]);
      if (!restaurant || !vendor) return badRequest(res, "Choose an existing restaurant and vendor.");
      if (branchId && (!branch || branch.restaurantId !== restaurantId)) return badRequest(res, "The selected branch does not belong to this restaurant.");
      if (kitchenId && (!kitchen || kitchen.restaurantId !== restaurantId)) return badRequest(res, "The selected kitchen does not belong to this restaurant.");
      if (branchId && kitchenId && (await prisma.kitchen.findFirst({ where: { id: kitchenId, branchId }, select: { id: true } })) === null) return badRequest(res, "The selected kitchen does not belong to this branch.");
      if (categoryId && !category) return badRequest(res, "Choose an existing category.");
      if (products.length !== productIds.length) return badRequest(res, "Choose active vegetables for every product override.");
      if (productIds.length) {
        const offers = await prisma.vendorProduct.findMany({
          where: { vendorId, productId: { in: productIds }, active: true },
          select: { productId: true }
        });
        if (offers.length !== productIds.length) {
          return badRequest(res, "The selected vendor must currently offer every overridden product.");
        }
      }
      const result = await prisma.$transaction(async tx => {
        if (productIds.length) {
          const existingOverrides = await tx.vendorAssignment.findMany({
            where: { restaurantId, productId: { in: productIds } },
            select: { productId: true }
          });
          if (existingOverrides.length) return { conflict: true, assignments: [] };
        }
        const savedAssignments = [];
        for (const assignedProductId of productIds.length ? productIds : [null]) {
          const existing = await tx.vendorAssignment.findFirst({
            where: { restaurantId, branchId, kitchenId, categoryId, productId: assignedProductId }
          });
          const assignment = !productIds.length && existing
            ? await tx.vendorAssignment.update({ where: { id: existing.id }, data: { vendorId, inherited: false } })
            : await tx.vendorAssignment.create({
              data: { restaurantId, branchId, kitchenId, categoryId, productId: assignedProductId, vendorId }
            });
          savedAssignments.push(assignment);
        }
        return { conflict: false, assignments: savedAssignments };
      }, { maxWait: 10000, timeout: 30000 });
      if (result.conflict) {
        return badRequest(res, "A product can only have one vendor override per restaurant. Remove its existing override before assigning it again.");
      }
      return res.status(200).json({ assignments: result.assignments });
    }
    if (req.method === "DELETE") {
      const id = z.string().min(1).safeParse(req.body?.id);
      if (!id.success) return badRequest(res, "An assignment id is required.");
      const deleted = await prisma.vendorAssignment.deleteMany({ where: { id: id.data } });
      if (!deleted.count) return res.status(404).json({ error: "Assignment not found." });
      return res.status(200).json({ deleted: true });
    }
    return methodNotAllowed(res, "GET, POST, DELETE");
  } catch (error) {
    return serverError(res, error);
  }
}
