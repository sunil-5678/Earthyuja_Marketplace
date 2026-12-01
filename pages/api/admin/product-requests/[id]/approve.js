import { requireUser, methodNotAllowed } from "../../../../../lib/auth";
import { serverError } from "../../../../../lib/api";
import { prisma } from "../../../../../lib/prisma";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");

  try {
    const result = await prisma.$transaction(async tx => {
      const productRequest = await tx.productRequest.findUnique({
        where: { id: req.query.id },
        include: { createdBy: { select: { id: true } } }
      });
      if (!productRequest) return { status: 404, error: "Vegetable request not found." };
      if (productRequest.status !== "PENDING") return { status: 409, error: "This vegetable request has already been approved." };

      const claimed = await tx.productRequest.updateMany({
        where: { id: productRequest.id, status: "PENDING" },
        data: { status: "APPROVED", reviewedById: auth.user.id, reviewedAt: new Date() }
      });
      if (!claimed.count) return { status: 409, error: "This vegetable request has already been approved." };

      const matchingProducts = await tx.product.findMany({
        where: { name: { equals: productRequest.name, mode: "insensitive" } },
        orderBy: { active: "desc" }
      });
      const others = await tx.productCategory.upsert({
        where: { name: "Others" },
        update: {},
        create: { name: "Others" }
      });
      const product = matchingProducts[0]
        ? await tx.product.update({
          where: { id: matchingProducts[0].id },
          data: { active: true, categoryId: matchingProducts[0].categoryId || others.id }
        })
        : await tx.product.create({
          data: {
            name: productRequest.name,
            unit: productRequest.unit,
            emoji: "🥬",
            season: "Year-round",
            active: true,
            categoryId: others.id
          }
        });

      const approved = await tx.productRequest.update({
        where: { id: productRequest.id },
        data: { productId: product.id }
      });
      const notification = await tx.notification.create({
        data: {
          userId: productRequest.createdBy.id,
          productRequestId: productRequest.id,
          eventType: "PRODUCT_REQUEST_APPROVED",
          title: "Vegetable request approved",
          message: `${product.name} has been added to the order catalog. You can select it the next time you create a kitchen order.`
        },
        select: { id: true }
      });
      await tx.auditEvent.create({
        data: {
          actorId: auth.user.id,
          action: "PRODUCT_REQUEST_APPROVED",
          details: `${approved.id}: ${product.id}`
        }
      });
      return { status: 200, requestId: approved.id, productId: product.id, notificationId: notification.id };
    }, { maxWait: 10000, timeout: 30000 });

    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.status(200).json({ status: "APPROVED", productId: result.productId });
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ error: "This vegetable has already been added to the catalog." });
    if (error.code === "P2028") {
      console.error("Vegetable request approval transaction timed out.", error);
      return res.status(503).json({ error: "Approval took too long to save. Refresh the vegetable requests and try again." });
    }
    return serverError(res, error);
  }
}
