import { requireUser, methodNotAllowed } from "../../lib/auth";
import { serverError } from "../../lib/api";
import { prisma } from "../../lib/prisma";
import { isPhoneNumberInUse, normalizePhoneNumber, phoneNumberSchema } from "../../lib/phone";
import { hash } from "bcryptjs";
import { z } from "zod";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Restaurant or kitchen access is required." });
  try {
    if (req.method === "POST") {
      if (!["BRANCH_MANAGER", "RESTAURANT_OWNER"].includes(auth.user.role)) return res.status(403).json({ error: "Only the owner or branch manager can create a kitchen." });
      const parsed = z.object({
        branchId: z.string().min(1),
        name: z.string().trim().min(2).max(80),
        managerName: z.string().trim().min(2).max(120),
        username: z.string().trim().min(3).max(60).regex(/^[a-zA-Z0-9._-]+$/),
        managerPhone: phoneNumberSchema,
        temporaryPassword: z.string().min(12).max(128)
      }).strict().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
      const branch = await prisma.branch.findFirst({
        where: {
          id: parsed.data.branchId,
          restaurantId: auth.user.restaurantId,
          ...(auth.user.role === "BRANCH_MANAGER" ? { id: auth.user.branchId } : {})
        }
      });
      if (!branch) return res.status(404).json({ error: "Branch not found in your account." });
      const phone = normalizePhoneNumber(parsed.data.managerPhone);
      if (await isPhoneNumberInUse(prisma, phone)) return res.status(409).json({ error: "That phone number is already in use." });
      const passwordHash = await hash(parsed.data.temporaryPassword, 12);
      const result = await prisma.$transaction(async tx => {
        const kitchen = await tx.kitchen.create({
          data: { name: parsed.data.name, restaurantId: auth.user.restaurantId, branchId: branch.id }
        });
        const manager = await tx.user.create({
          data: {
            name: parsed.data.managerName,
            username: parsed.data.username,
            phone,
            passwordHash,
            role: "KITCHEN_MANAGER",
            restaurantId: auth.user.restaurantId,
            branchId: branch.id,
            kitchenId: kitchen.id,
            mustChangePassword: true
          },
          select: { id: true, name: true, username: true, phone: true }
        });
        await tx.auditEvent.create({ data: { actorId: auth.user.id, action: "KITCHEN_CREATED", details: `${kitchen.id}: ${manager.id}` } });
        return { ...kitchen, manager };
      }, { maxWait: 5000, timeout: 10000 });
      return res.status(201).json({ kitchen: result });
    }
    if (req.method !== "GET") return methodNotAllowed(res, "GET, POST");
    const kitchens = await prisma.kitchen.findMany({
      where: auth.user.role === "KITCHEN_MANAGER"
        ? { id: auth.user.kitchenId, restaurantId: auth.user.restaurantId }
        : auth.user.role === "BRANCH_MANAGER"
          ? { branchId: auth.user.branchId, restaurantId: auth.user.restaurantId }
          : { restaurantId: auth.user.restaurantId },
      orderBy: { name: "asc" },
      include: { branch: { select: { id: true, name: true } }, users: { where: { role: "KITCHEN_MANAGER" }, select: { id: true, name: true, username: true, phone: true } } }
    });
    return res.status(200).json({ kitchens });
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ error: "That kitchen name or manager username is already in use." });
    return serverError(res, error);
  }
}
