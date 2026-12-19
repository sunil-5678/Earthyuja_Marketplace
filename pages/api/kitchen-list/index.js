import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { resolveVendorSequences } from "../../../lib/orders";
import { isRestaurantRole } from "../../../lib/roles";
import { prisma } from "../../../lib/prisma";

const createSchema = z.object({
  kitchenId: z.string().min(1),
  productId: z.string().min(1).optional(),
  productName: z.string().trim().min(2).max(80).optional(),
  categoryName: z.string().trim().min(2).max(80).optional(),
  unit: z.string().trim().max(24).optional().default(""),
  sourceVendorName: z.string().trim().max(120).optional().default(""),
  sourceVendorPhone: z.string().trim().max(32).optional().default("")
}).strict().refine(
  value => value.productId
    ? !value.productName && !value.categoryName && !value.sourceVendorName && !value.sourceVendorPhone
    : Boolean(value.productName && value.categoryName),
  "Choose an offered catalog product or provide a product name and category."
);

const updateSchema = z.object({
  id: z.string().min(1),
  productName: z.string().trim().min(2).max(80),
  categoryName: z.string().trim().min(2).max(80),
  unit: z.string().trim().max(24).optional().default(""),
  sourceVendorName: z.string().trim().max(120).optional().default(""),
  sourceVendorPhone: z.string().trim().max(32).optional().default("")
}).strict();

function kitchenScope(user) {
  return {
    restaurantId: user.restaurantId,
    ...(user.role === "BRANCH_MANAGER" ? { branchId: user.branchId } : {}),
    ...(user.role === "KITCHEN_MANAGER" ? { id: user.kitchenId } : {})
  };
}

function mapKitchenListItem(item) {
  return {
    ...item,
    productName: item.product?.name || item.productName,
    categoryName: item.product?.category?.name || item.categoryName,
    unit: item.product?.unit || item.unit
  };
}

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Restaurant or kitchen access is required." });
  if (!auth.user.restaurantId || !isRestaurantRole(auth.user.role)) {
    return res.status(403).json({ error: "Only restaurant teams can access kitchen lists." });
  }

  try {
    if (req.method === "GET") {
      const requestedKitchenId = typeof req.query.kitchenId === "string" ? req.query.kitchenId : "";
      const kitchenWhere = kitchenScope(auth.user);
      const kitchens = await prisma.kitchen.findMany({
        where: {
          ...kitchenWhere,
          ...(requestedKitchenId ? { AND: [{ id: requestedKitchenId }] } : {})
        },
        select: { id: true }
      });
      if (requestedKitchenId && !kitchens.length) {
        return res.status(404).json({ error: "Kitchen not found in your account." });
      }
      const items = await prisma.kitchenListItem.findMany({
        where: { kitchenId: { in: kitchens.map(kitchen => kitchen.id) } },
        include: {
          kitchen: { select: { id: true, name: true, branch: { select: { id: true, name: true } } } },
          product: { select: { id: true, name: true, unit: true, category: { select: { id: true, name: true } } } },
          createdBy: { select: { id: true, name: true } }
        },
        orderBy: [{ categoryName: "asc" }, { productName: "asc" }]
      });
      return res.status(200).json({ items: items.map(mapKitchenListItem) });
    }

    if (req.method === "POST") {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      const { kitchenId, productId, productName, categoryName, unit, sourceVendorName, sourceVendorPhone } = parsed.data;
      const kitchen = await prisma.kitchen.findFirst({
        where: { id: kitchenId, ...kitchenScope(auth.user) },
        select: { id: true, restaurantId: true, branchId: true }
      });
      if (!kitchen) return res.status(404).json({ error: "Kitchen not found in your account." });

      let itemData;
      if (productId) {
        const product = await prisma.product.findFirst({
          where: { id: productId, active: true },
          select: { id: true, name: true, unit: true, categoryId: true, category: { select: { name: true } } }
        });
        if (!product) return badRequest(res, "Choose an active product from the order catalog.");
        const sequence = await resolveVendorSequences(
          kitchen.restaurantId,
          kitchen.branchId,
          kitchen.id,
          [product]
        );
        if (!sequence.get(product.id)?.length) {
          return badRequest(res, "Only products currently available to this kitchen can be added from the order catalog.");
        }
        const duplicate = await prisma.kitchenListItem.findFirst({
          where: {
            kitchenId,
            OR: [
              { productId: product.id },
              {
                productId: null,
                productName: { equals: product.name, mode: "insensitive" },
                categoryName: { equals: product.category?.name || "Uncategorized", mode: "insensitive" }
              }
            ]
          },
          select: { id: true }
        });
        if (duplicate) return res.status(409).json({ error: "This product is already on the kitchen list." });
        itemData = {
          productId: product.id,
          productName: product.name,
          categoryName: product.category?.name || "Uncategorized",
          unit: product.unit
        };
      } else {
        const duplicate = await prisma.kitchenListItem.findFirst({
          where: {
            kitchenId,
            productId: null,
            productName: { equals: productName, mode: "insensitive" },
            categoryName: { equals: categoryName, mode: "insensitive" }
          },
          select: { id: true }
        });
        if (duplicate) return res.status(409).json({ error: "This product is already on the kitchen list." });
        itemData = {
          productName,
          categoryName,
          unit,
          sourceVendorName: sourceVendorName || null,
          sourceVendorPhone: sourceVendorPhone || null
        };
      }

      const item = await prisma.kitchenListItem.create({
        data: {
          ...itemData,
          restaurantId: kitchen.restaurantId,
          branchId: kitchen.branchId,
          kitchenId,
          createdById: auth.user.id
        },
        include: {
          kitchen: { select: { id: true, name: true, branch: { select: { id: true, name: true } } } },
          product: { select: { id: true, name: true, unit: true, category: { select: { id: true, name: true } } } },
          createdBy: { select: { id: true, name: true } }
        }
      });
      return res.status(201).json({ item: mapKitchenListItem(item) });
    }

    if (req.method === "PATCH") {
      const parsed = updateSchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      const { id, productName, categoryName, unit, sourceVendorName, sourceVendorPhone } = parsed.data;
      const existing = await prisma.kitchenListItem.findFirst({
        where: {
          id,
          productId: null,
          kitchen: kitchenScope(auth.user)
        },
        select: { id: true, kitchenId: true }
      });
      if (!existing) return res.status(404).json({ error: "Editable kitchen-list item not found." });
      const duplicate = await prisma.kitchenListItem.findFirst({
        where: {
          kitchenId: existing.kitchenId,
          id: { not: id },
          productId: null,
          productName: { equals: productName, mode: "insensitive" },
          categoryName: { equals: categoryName, mode: "insensitive" }
        },
        select: { id: true }
      });
      if (duplicate) return res.status(409).json({ error: "This product is already on the kitchen list." });
      const item = await prisma.kitchenListItem.update({
        where: { id },
        data: {
          productName,
          categoryName,
          unit,
          sourceVendorName: sourceVendorName || null,
          sourceVendorPhone: sourceVendorPhone || null
        },
        include: {
          kitchen: { select: { id: true, name: true, branch: { select: { id: true, name: true } } } },
          product: { select: { id: true, name: true, unit: true, category: { select: { id: true, name: true } } } },
          createdBy: { select: { id: true, name: true } }
        }
      });
      return res.status(200).json({ item: mapKitchenListItem(item) });
    }

    if (req.method === "DELETE") {
      const id = z.string().min(1).safeParse(req.body?.id);
      if (!id.success) return badRequest(res, "A kitchen-list item id is required.");
      const deleted = await prisma.kitchenListItem.deleteMany({
        where: { id: id.data, kitchen: kitchenScope(auth.user) }
      });
      if (!deleted.count) return res.status(404).json({ error: "Kitchen-list item not found." });
      return res.status(200).json({ deleted: true });
    }

    return methodNotAllowed(res, "GET, POST, PATCH, DELETE");
  } catch (error) {
    return serverError(res, error);
  }
}
