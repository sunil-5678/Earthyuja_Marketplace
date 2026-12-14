import { requireUser } from "../../lib/auth";
import { serverError } from "../../lib/api";
import { prisma } from "../../lib/prisma";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res });
  if (!auth.user) return res.status(auth.status).json({ error: "Sign in to continue." });
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const products = await prisma.product.findMany({
      where: { active: true },
      include: { category: { select: { id: true, name: true, emoji: true, imageUrl: true } } },
      orderBy: [{ category: { name: "asc" } }, { name: "asc" }]
    });
    return res.status(200).json({ products });
  } catch (error) {
    return serverError(res, error);
  }
}
