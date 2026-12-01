import { hash } from "bcryptjs";
import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { prisma } from "../../../lib/prisma";

const userSchema = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("RESTAURANT"),
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254),
    password: z.string().min(12).max(128),
    restaurantId: z.string().min(1)
  }).strict(),
  z.object({
    role: z.literal("VENDOR"),
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254),
    password: z.string().min(12).max(128),
    vendorId: z.string().min(1)
  }).strict()
]);

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const parsed = userSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
  try {
    const data = parsed.data;
    if (data.role === "RESTAURANT" && !await prisma.restaurant.findUnique({ where: { id: data.restaurantId }, select: { id: true } })) {
      return badRequest(res, "Choose an existing restaurant.");
    }
    if (data.role === "VENDOR" && !await prisma.vendor.findUnique({ where: { id: data.vendorId }, select: { id: true } })) {
      return badRequest(res, "Choose an existing vendor.");
    }
    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email.toLowerCase(),
        passwordHash: await hash(data.password, 12),
        role: data.role,
        restaurantId: data.role === "RESTAURANT" ? data.restaurantId : null,
        vendorId: data.role === "VENDOR" ? data.vendorId : null
      },
      select: { id: true, name: true, email: true, role: true, restaurantId: true, vendorId: true }
    });
    return res.status(201).json({ user });
  } catch (error) {
    if (error.code === "P2002") return badRequest(res, "An account already uses that email address.");
    return serverError(res, error);
  }
}
