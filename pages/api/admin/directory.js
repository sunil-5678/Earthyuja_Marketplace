import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { prisma } from "../../../lib/prisma";

const directorySchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("restaurant"),
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(32).optional().default(""),
    location: z.string().trim().max(300).optional().default(""),
    city: z.string().trim().max(120).optional().default(""),
    pincode: z.string().trim().max(16).optional().default(""),
    branchName: z.string().trim().min(2).max(80),
    kitchens: z.array(z.string().trim().min(2).max(80)).min(1).max(30)
  }).strict(),
  z.object({
    type: z.literal("vendor"),
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(32).optional().default(""),
    location: z.string().trim().max(300).optional().default(""),
    city: z.string().trim().max(120).optional().default(""),
    pincode: z.string().trim().max(16).optional().default("")
  }).strict()
]).superRefine((value, context) => {
  if (value.type === "restaurant" && new Set(value.kitchens).size !== value.kitchens.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["kitchens"], message: "Kitchen names must be unique." });
  }
});

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);

  const partnerUpdateSchema = z.discriminatedUnion("type", [
    z.object({
      type: z.literal("restaurant"),
      id: z.string().min(1),
      name: z.string().trim().min(2).max(120),
      phone: z.string().trim().max(32).optional().default(""),
      location: z.string().trim().max(300).optional().default(""),
      city: z.string().trim().max(120).optional().default(""),
      pincode: z.string().trim().max(16).optional().default("")
    }).strict(),
    z.object({
      type: z.literal("vendor"),
      id: z.string().min(1),
      name: z.string().trim().min(2).max(120),
      phone: z.string().trim().max(32).optional().default(""),
      location: z.string().trim().max(300).optional().default(""),
      city: z.string().trim().max(120).optional().default(""),
      pincode: z.string().trim().max(16).optional().default("")
    }).strict()
  ]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  try {
    if (req.method === "GET") {
      const [restaurants, vendors, users] = await Promise.all([
        prisma.restaurant.findMany({ include: { kitchens: { orderBy: { name: "asc" } }, users: { select: { id: true, name: true, email: true, role: true } } }, orderBy: { name: "asc" } }),
        prisma.vendor.findMany({
          include: {
            users: { select: { id: true, name: true, email: true, role: true } },
            products: { where: { active: true }, select: { productId: true, price: true } }
          },
          orderBy: { name: "asc" }
        }),
        prisma.user.findMany({ where: { role: { not: "ADMIN" } }, select: { id: true, name: true, email: true, phone: true, role: true, restaurantId: true, vendorId: true }, orderBy: { name: "asc" } })
      ]);
      return res.status(200).json({ restaurants, vendors, users });
    }
    if (req.method === "POST") {
      const parsed = directorySchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      if (parsed.data.type === "vendor") {
        const vendor = await prisma.vendor.create({
          data: {
            name: parsed.data.name,
            phone: parsed.data.phone,
            location: parsed.data.location,
            city: parsed.data.city,
            pincode: parsed.data.pincode
          }
        });
        return res.status(201).json({ vendor });
      }
      const restaurant = await prisma.$transaction(async tx => {
        const createdRestaurant = await tx.restaurant.create({
          data: {
            name: parsed.data.name,
            phone: parsed.data.phone,
            location: parsed.data.location,
            city: parsed.data.city,
            pincode: parsed.data.pincode
          }
        });
        const branch = await tx.branch.create({
          data: {
            name: parsed.data.branchName,
            isDefault: true,
            restaurantId: createdRestaurant.id
          }
        });
        const kitchens = await Promise.all(parsed.data.kitchens.map(name => tx.kitchen.create({
          data: {
            name,
            restaurantId: createdRestaurant.id,
            branchId: branch.id
          }
        })));
        return { ...createdRestaurant, branches: [branch], kitchens };
      });
      return res.status(201).json({ restaurant });
    }
    if (req.method === "PATCH") {
      const parsed = partnerUpdateSchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      const { id, name, phone, location, city, pincode } = parsed.data;
      if (parsed.data.type === "restaurant") {
        const restaurant = await prisma.restaurant.update({
          where: { id },
          data: { name, phone, location, city, pincode }
        });
        return res.status(200).json({ restaurant });
      }
      const vendor = await prisma.vendor.update({
        where: { id },
        data: { name, phone, location, city, pincode }
      });
      return res.status(200).json({ vendor });
    }
    return methodNotAllowed(res, "GET, POST, PATCH");
  } catch (error) {
    if (error.code === "P2002") return badRequest(res, "That name or kitchen already exists.");
    if (error.code === "P2025") return res.status(404).json({ error: "Partner not found." });
    return serverError(res, error);
  }
}
