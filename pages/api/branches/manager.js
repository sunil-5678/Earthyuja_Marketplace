import { hash } from "bcryptjs";
import { z } from "zod";
import { badRequest, serverError } from "../../../lib/api";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { prisma } from "../../../lib/prisma";
import { isPhoneNumberInUse, normalizePhoneNumber, phoneNumberSchema } from "../../../lib/phone";

const managerSchema = z.object({
  branchId: z.string().min(1),
  managerName: z.string().trim().min(2).max(120),
  username: z.string().trim().min(3).max(60).regex(/^[a-zA-Z0-9._-]+$/),
  managerPhone: phoneNumberSchema,
  temporaryPassword: z.string().min(12).max(128)
}).strict();

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["RESTAURANT_OWNER"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Restaurant owner access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const parsed = managerSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);

  try {
    const branch = await prisma.branch.findFirst({
      where: { id: parsed.data.branchId, restaurantId: auth.user.restaurantId },
      select: { id: true }
    });
    if (!branch) return res.status(404).json({ error: "Branch not found in your restaurant." });
    const existingManager = await prisma.user.findFirst({
      where: { branchId: branch.id, role: "BRANCH_MANAGER" },
      select: { id: true }
    });
    if (existingManager) return res.status(409).json({ error: "This branch already has a manager account." });

    const phone = normalizePhoneNumber(parsed.data.managerPhone);
    if (await isPhoneNumberInUse(prisma, phone)) return res.status(409).json({ error: "That phone number is already in use." });
    const passwordHash = await hash(parsed.data.temporaryPassword, 12);
    const manager = await prisma.$transaction(async tx => {
      const created = await tx.user.create({
        data: {
          name: parsed.data.managerName,
          username: parsed.data.username,
          phone,
          passwordHash,
          role: "BRANCH_MANAGER",
          restaurantId: auth.user.restaurantId,
          branchId: branch.id,
          mustChangePassword: true
        },
        select: { id: true, name: true, username: true, phone: true }
      });
      await tx.auditEvent.create({ data: { actorId: auth.user.id, action: "BRANCH_MANAGER_CREATED", details: `${branch.id}:${created.id}` } });
      return created;
    }, { maxWait: 5000, timeout: 10000 });
    return res.status(201).json({ manager });
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ error: "That username is already in use." });
    return serverError(res, error);
  }
}
