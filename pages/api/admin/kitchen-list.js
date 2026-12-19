import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { serverError } from "../../../lib/api";
import { prisma } from "../../../lib/prisma";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  if (req.method !== "GET") return methodNotAllowed(res, "GET");

  try {
    const items = await prisma.kitchenListItem.findMany({
      include: {
        restaurant: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        kitchen: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
        product: { select: { id: true, name: true, category: { select: { id: true, name: true } } } }
      },
      orderBy: [{ restaurant: { name: "asc" } }, { branch: { name: "asc" } }, { kitchen: { name: "asc" } }, { createdAt: "desc" }]
    });

    return res.status(200).json({
      items: items.map(item => ({
        ...item,
        productName: item.product?.name || item.productName,
        categoryName: item.product?.category?.name || item.categoryName
      }))
    });
  } catch (error) {
    return serverError(res, error);
  }
}
