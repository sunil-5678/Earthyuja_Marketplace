import { hash } from "bcryptjs";
import { z } from "zod";
import { badRequest, serverError } from "../../lib/api";
import { methodNotAllowed, requireUser } from "../../lib/auth";
import { prisma } from "../../lib/prisma";
import { isPhoneNumberInUse, normalizePhoneNumber, phoneNumberSchema } from "../../lib/phone";

const createSchema = z.object({
  name: z.string().trim().min(2).max(120),
  location: z.string().trim().max(300).optional().default(""),
  managerName: z.string().trim().min(2).max(120),
  username: z.string().trim().min(3).max(60).regex(/^[a-zA-Z0-9._-]+$/),
  managerPhone: phoneNumberSchema,
  temporaryPassword: z.string().min(12).max(128)
}).strict();

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["RESTAURANT_OWNER", "BRANCH_MANAGER", "RESTAURANT"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Restaurant owner access is required." });
  try {
    if (req.method === "GET") {
      const where = {
        restaurantId: auth.user.restaurantId,
        ...(auth.user.role === "BRANCH_MANAGER" ? { id: auth.user.branchId } : {})
      };
      const [branches, totalBranches] = await Promise.all([
        prisma.branch.findMany({
          where,
          include: {
            kitchens: { orderBy: { name: "asc" } },
            users: { where: { role: "BRANCH_MANAGER" }, select: { id: true, name: true, username: true, phone: true } }
          },
          orderBy: [{ isDefault: "desc" }, { name: "asc" }]
        }),
        prisma.branch.count({ where: { restaurantId: auth.user.restaurantId } })
      ]);
      return res.status(200).json({ branches, totalBranches });
    }
    if (req.method !== "POST") return methodNotAllowed(res, "GET, POST");
    if (auth.user.role !== "RESTAURANT_OWNER") return res.status(403).json({ error: "Only the restaurant owner can create a branch." });
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);

    const phone = normalizePhoneNumber(parsed.data.managerPhone);
    if (await isPhoneNumberInUse(prisma, phone)) return res.status(409).json({ error: "That phone number is already in use." });
    const passwordHash = await hash(parsed.data.temporaryPassword, 12);
    const branch = await prisma.$transaction(async tx => {
      const created = await tx.branch.create({
        data: {
          name: parsed.data.name,
          location: parsed.data.location,
          restaurantId: auth.user.restaurantId
        }
      });
      const manager = await tx.user.create({
        data: {
          name: parsed.data.managerName,
          username: parsed.data.username,
          phone,
          passwordHash,
          role: "BRANCH_MANAGER",
          restaurantId: auth.user.restaurantId,
          branchId: created.id,
          mustChangePassword: true
        },
        select: { id: true, name: true, username: true, phone: true }
      });
      await tx.kitchen.create({ data: { name: "Meal", restaurantId: auth.user.restaurantId, branchId: created.id } });
      await tx.auditEvent.create({ data: { actorId: auth.user.id, action: "BRANCH_CREATED", details: `${created.id}: ${manager.id}` } });
      return { ...created, manager };
    }, { maxWait: 5000, timeout: 10000 });
    return res.status(201).json({ branch });
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ error: "A branch with that name or a user with that username already exists." });
    return serverError(res, error);
  }
}
