import { z } from "zod";
import { requireUser, methodNotAllowed } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { prisma } from "../../../lib/prisma";
import { isRestaurantRole } from "../../../lib/roles";

const requestSchema = z.object({
  name: z.string().trim().min(2).max(80),
  unit: z.string().trim().min(1).max(24),
  note: z.string().trim().max(500).optional().default("")
}).strict();

export default async function handler(req, res) {
  const auth = await requireUser({ req, res });
  if (!auth.user) return res.status(auth.status).json({ error: "Sign in to continue." });

  if (req.method === "GET") {
    try {
      const where = auth.user.role === "ADMIN"
        ? {}
        : isRestaurantRole(auth.user.role)
          ? {
            restaurantId: auth.user.restaurantId,
            ...(auth.user.role === "BRANCH_MANAGER" ? { branchId: auth.user.branchId } : {}),
            ...(auth.user.role === "KITCHEN_MANAGER" ? { kitchenId: auth.user.kitchenId } : {})
          }
          : null;
      if (!where) return res.status(403).json({ error: "Vendor accounts cannot access vegetable requests." });
      const requests = await prisma.productRequest.findMany({
        where,
        include: {
          restaurant: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
          reviewedBy: { select: { id: true, name: true } },
          product: { select: { id: true, name: true } }
        },
        orderBy: [{ status: "asc" }, { createdAt: "desc" }]
      });
      return res.status(200).json({ requests });
    } catch (error) {
      return serverError(res, error);
    }
  }

  if (req.method === "POST") {
    if (!isRestaurantRole(auth.user.role) || !auth.user.restaurantId) {
      return res.status(403).json({ error: "Only restaurant accounts can request vegetables." });
    }
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
    try {
      const existingProduct = await prisma.product.findFirst({
        where: { name: { equals: parsed.data.name, mode: "insensitive" }, active: true },
        select: { id: true, name: true }
      });
      if (existingProduct) return badRequest(res, `${existingProduct.name} is already available in the order catalog.`);

      const existingRequest = await prisma.productRequest.findFirst({
        where: {
          restaurantId: auth.user.restaurantId,
          status: "PENDING",
          name: { equals: parsed.data.name, mode: "insensitive" }
        },
        select: { id: true }
      });
      if (existingRequest) return res.status(409).json({ error: "Your restaurant already has this vegetable request pending." });

      const productRequest = await prisma.productRequest.create({
        data: {
          ...parsed.data,
          restaurantId: auth.user.restaurantId,
          branchId: auth.user.branchId,
          kitchenId: auth.user.kitchenId,
          createdById: auth.user.id
        },
        select: { id: true, name: true, unit: true, note: true, status: true, createdAt: true }
      });
      return res.status(201).json({ request: productRequest });
    } catch (error) {
      return serverError(res, error);
    }
  }

  return methodNotAllowed(res, "GET, POST");
}
