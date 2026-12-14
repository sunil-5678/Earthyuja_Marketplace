import { z } from "zod";
import { badRequest, serverError } from "../../../lib/api";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { syncInheritedCategoryRoutes } from "../../../lib/routing";
import { prisma } from "../../../lib/prisma";

const offerSchema = z.object({
  productId: z.string().min(1).optional(),
  name: z.string().trim().min(2).max(80).optional(),
  unit: z.string().trim().min(1).max(24).optional(),
  emoji: z.string().trim().min(1).max(8).optional().default("🥬"),
  price: z.number().finite().min(0).max(10000000),
  active: z.boolean().optional().default(true)
}).strict().refine(value => Boolean(value.productId) || Boolean(value.name && value.unit), "Select a catalog product or provide a new product name and unit.");

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["VENDOR"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Vendor access is required." });
  try {
    if (req.method === "GET") {
      const [products, offered] = await Promise.all([
        prisma.product.findMany({
          where: { active: true },
          include: { category: { select: { id: true, name: true } } },
          orderBy: [{ category: { name: "asc" } }, { name: "asc" }]
        }),
        prisma.vendorProduct.findMany({ where: { vendorId: auth.user.vendorId }, select: { productId: true, price: true, active: true } })
      ]);
      const offers = new Map(offered.map(item => [item.productId, item]));
      return res.status(200).json({
        products: products.map(product => ({
          ...product,
          offer: offers.has(product.id)
            ? { ...offers.get(product.id), price: Number(offers.get(product.id).price) }
            : null
        }))
      });
    }
    if (req.method !== "POST" && req.method !== "PATCH") return methodNotAllowed(res, "GET, POST, PATCH");
    const parsed = offerSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
    const { productId, name, unit, emoji, price, active } = parsed.data;
    let product;
    if (productId) {
      product = await prisma.product.findFirst({ where: { id: productId, active: true } });
      if (!product) return res.status(404).json({ error: "Active catalog product not found." });
    } else {
      product = await prisma.product.findFirst({
        where: { name: { equals: name, mode: "insensitive" } }
      });
      if (product && !product.active) return badRequest(res, "This catalog product is inactive. Ask the administrator to reactivate it before offering it.");
      if (!product) {
        const category = await prisma.productCategory.upsert({
          where: { name: "Others" },
          update: {},
          create: { name: "Others" }
        });
        product = await prisma.product.create({
          data: { name, unit, emoji, categoryId: category.id }
        });
      }
    }
    const offer = await prisma.$transaction(async tx => {
      const savedOffer = await tx.vendorProduct.upsert({
        where: { vendorId_productId: { vendorId: auth.user.vendorId, productId: product.id } },
        update: { price, active },
        create: { vendorId: auth.user.vendorId, productId: product.id, price, active }
      });
      if (product.categoryId) await syncInheritedCategoryRoutes(tx, product.categoryId);
      return savedOffer;
    }, { timeout: 15000 });
    return res.status(req.method === "POST" ? 201 : 200).json({
      product,
      offer: { ...offer, price: Number(offer.price) }
    });
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ error: "A vegetable with that name already exists. Select it from the catalog instead." });
    return serverError(res, error);
  }
}
