import { compare, hash } from "bcryptjs";
import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { prisma } from "../../../lib/prisma";

const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(12).max(128)
}).strict();

export default async function handler(req, res) {
  const auth = await requireUser({ req, res });
  if (!auth.user) return res.status(auth.status).json({ error: "Sign in to continue." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const parsed = passwordSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
  try {
    const stored = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { passwordHash: true } });
    if (!stored || !(await compare(parsed.data.currentPassword, stored.passwordHash))) {
      return res.status(400).json({ error: "Current password is incorrect." });
    }
    if (await compare(parsed.data.newPassword, stored.passwordHash)) {
      return badRequest(res, "Choose a new password different from your current password.");
    }
    const passwordHash = await hash(parsed.data.newPassword, 12);
    await prisma.$transaction([
      prisma.user.update({ where: { id: auth.user.id }, data: { passwordHash, mustChangePassword: false } }),
      prisma.auditEvent.create({ data: { actorId: auth.user.id, action: "PASSWORD_CHANGED" } })
    ]);
    return res.status(200).json({ updated: true });
  } catch (error) {
    return serverError(res, error);
  }
}
