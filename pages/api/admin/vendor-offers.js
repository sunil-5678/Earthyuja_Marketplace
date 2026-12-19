import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { serverError } from "../../../lib/api";
import { prisma } from "../../../lib/prisma";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  if (req.method !== "GET") return methodNotAllowed(res, "GET");

  try {
    const offers = await prisma.vendorProduct.findMany({
      include: {
        vendor: { select: { id: true, name: true } },
        product: {
          select: {
            id: true,
            name: true,
            unit: true,
            active: true,
            category: { select: { id: true, name: true } }
          }
        }
      },
      orderBy: [{ vendor: { name: "asc" } }, { product: { name: "asc" } }]
    });

    return res.status(200).json({
      offers: offers.map(offer => ({
        id: offer.id,
        vendorId: offer.vendor.id,
        vendorName: offer.vendor.name,
        productId: offer.product.id,
        productName: offer.product.name,
        categoryId: offer.product.category?.id || "",
        categoryName: offer.product.category?.name || "Uncategorized",
        unit: offer.product.unit,
        price: Number(offer.price),
        offerActive: offer.active,
        productActive: offer.product.active
      }))
    });
  } catch (error) {
    return serverError(res, error);
  }
}
