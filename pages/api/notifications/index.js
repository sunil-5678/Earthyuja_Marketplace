import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../lib/auth";
import { badRequest, serverError } from "../../../lib/api";
import { prisma } from "../../../lib/prisma";

const readSchema = z.object({ id: z.string().min(1).optional(), all: z.literal(true).optional() })
  .strict()
  .refine(value => Boolean(value.id) !== Boolean(value.all), "Choose one notification or mark all as read.");

export default async function handler(req, res) {
  const auth = await requireUser({ req, res });
  if (!auth.user) return res.status(auth.status).json({ error: "Sign in to continue." });
  try {
    if (req.method === "GET") {
      const notifications = await prisma.notification.findMany({
        where: { userId: auth.user.id },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, eventType: true, orderId: true, title: true, message: true, readAt: true, createdAt: true }
      });
      return res.status(200).json({ notifications, unreadCount: notifications.filter(item => !item.readAt).length });
    }
    if (req.method === "PATCH") {
      const parsed = readSchema.safeParse(req.body);
      if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);
      const result = await prisma.notification.updateMany({
        where: parsed.data.all
          ? { userId: auth.user.id, readAt: null }
          : { id: parsed.data.id, userId: auth.user.id, readAt: null },
        data: { readAt: new Date() }
      });
      return res.status(200).json({ updated: result.count });
    }
    return methodNotAllowed(res, "GET, PATCH");
  } catch (error) {
    return serverError(res, error);
  }
}
