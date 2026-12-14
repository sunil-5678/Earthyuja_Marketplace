import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { prisma } from "../../../lib/prisma";

const directorySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("restaurant"), name: z.string().trim().min(2).max(120), phone: z.string().trim().max(32).optional().default(""), kitchens: z.array(z.string().trim().min(2).max(80)).min(1).max(30) }).strict(),
  z.object({ type: z.literal("vendor"), name: z.string().trim().min(2).max(120), phone: z.string().trim().max(32).optional().default("") }).strict()
]).superRefine((value, context) => {
  if (value.type === "restaurant" && new Set(value.kitchens).size !== value.kitchens.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["kitchens"], message: "Kitchen names must be unique." });
  }
});

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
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
        const vendor = await prisma.vendor.create({ data: { name: parsed.data.name, phone: parsed.data.phone } });
        return res.status(201).json({ vendor });
      }
      const restaurant = await prisma.restaurant.create({
        data: { name: parsed.data.name, phone: parsed.data.phone, kitchens: { create: parsed.data.kitchens.map(name => ({ name })) } },
        include: { kitchens: true }
      });
      return res.status(201).json({ restaurant });
    }
    return methodNotAllowed(res, "GET, POST");
  } catch (error) {
    if (error.code === "P2002") return badRequest(res, "That name or kitchen already exists.");
    return serverError(res, error);
  }
}
