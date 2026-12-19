import { requireUser } from "../../lib/auth";
import { serverError } from "../../lib/api";
import { isRestaurantRole } from "../../lib/roles";
import { resolveVendorSequences } from "../../lib/orders";
import { prisma } from "../../lib/prisma";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res });
  if (!auth.user) return res.status(auth.status).json({ error: "Sign in to continue." });
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    let products = await prisma.product.findMany({
      where: { active: true },
      include: { category: { select: { id: true, name: true, emoji: true, imageUrl: true } } },
      orderBy: [{ category: { name: "asc" } }, { name: "asc" }]
    });
    if (isRestaurantRole(auth.user.role)) {
      let kitchen = null;
      const requestedKitchenId = typeof req.query.kitchenId === "string" ? req.query.kitchenId : "";
      if (auth.user.role === "KITCHEN_MANAGER") {
        if (requestedKitchenId && requestedKitchenId !== auth.user.kitchenId) {
          return res.status(403).json({ error: "You can only view products for your assigned kitchen." });
        }
        kitchen = await prisma.kitchen.findFirst({
          where: { id: auth.user.kitchenId, restaurantId: auth.user.restaurantId },
          select: { id: true, branchId: true }
        });
      } else if (requestedKitchenId) {
        kitchen = await prisma.kitchen.findFirst({
          where: {
            id: requestedKitchenId,
            restaurantId: auth.user.restaurantId,
            ...(auth.user.role === "BRANCH_MANAGER" ? { branchId: auth.user.branchId } : {})
          },
          select: { id: true, branchId: true }
        });
        if (!kitchen) return res.status(404).json({ error: "Kitchen not found in your account." });
      }

      const branchId = kitchen?.branchId || (
        auth.user.role === "BRANCH_MANAGER" ? auth.user.branchId : null
      );
      const sequences = await resolveVendorSequences(
        auth.user.restaurantId,
        branchId,
        kitchen?.id || null,
        products,
        {
          includeAllBranches: !kitchen && auth.user.role !== "BRANCH_MANAGER",
          includeAllKitchens: !kitchen
        }
      );
      products = products.filter(product => sequences.get(product.id)?.length);
    }
    return res.status(200).json({ products });
  } catch (error) {
    return serverError(res, error);
  }
}
