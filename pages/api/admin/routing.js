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
  vendorId: z.string().min(1)
}).strict().refine(value => !(value.categoryId && value.productId), "Choose a category or a product, not both.");

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  try {
    if (req.method === "GET") {
      const assignments = await prisma.vendorAssignment.findMany({
        include: { restaurant: true, branch: true, kitchen: true, category: true, product: true, vendor: true },
        orderBy: [{ restaurant: { name: "asc" } }, { createdAt: "desc" }]
      });
      return res.status(200).json({ assignments });
    }
    if (req.method === "POST") {
      const parsed = assignmentSchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      const { restaurantId, branchId = null, kitchenId = null, categoryId = null, productId = null, vendorId } = parsed.data;
      const [restaurant, vendor, branch, kitchen, category, product] = await Promise.all([
        prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true } }),
        prisma.vendor.findUnique({ where: { id: vendorId }, select: { id: true } }),
        branchId ? prisma.branch.findUnique({ where: { id: branchId }, select: { id: true, restaurantId: true } }) : null,
        kitchenId ? prisma.kitchen.findUnique({ where: { id: kitchenId }, select: { id: true, restaurantId: true } }) : null,
        categoryId ? prisma.productCategory.findUnique({ where: { id: categoryId }, select: { id: true } }) : null,
        productId ? prisma.product.findFirst({ where: { id: productId, active: true }, select: { id: true } }) : null
      ]);
      if (!restaurant || !vendor) return badRequest(res, "Choose an existing restaurant and vendor.");
      if (branchId && (!branch || branch.restaurantId !== restaurantId)) return badRequest(res, "The selected branch does not belong to this restaurant.");
      if (kitchenId && (!kitchen || kitchen.restaurantId !== restaurantId)) return badRequest(res, "The selected kitchen does not belong to this restaurant.");
      if (branchId && kitchenId && (await prisma.kitchen.findFirst({ where: { id: kitchenId, branchId }, select: { id: true } })) === null) return badRequest(res, "The selected kitchen does not belong to this branch.");
      if (categoryId && !category) return badRequest(res, "Choose an existing category.");
      if (productId && !product) return badRequest(res, "Choose an active vegetable.");
      const existing = await prisma.vendorAssignment.findFirst({ where: { restaurantId, branchId, kitchenId, categoryId, productId } });
      const assignment = existing
        ? await prisma.vendorAssignment.update({ where: { id: existing.id }, data: { vendorId, inherited: false } })
        : await prisma.vendorAssignment.create({ data: { restaurantId, branchId, kitchenId, categoryId, productId, vendorId } });
      return res.status(existing ? 200 : 201).json({ assignment });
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
