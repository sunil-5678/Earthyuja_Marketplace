import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { serverError } from "../../../../lib/api";
import { prisma } from "../../../../lib/prisma";
import { canSeeRestaurantPrices, isRestaurantRole } from "../../../../lib/roles";

export default async function handler(req, res) {
  const auth = await requireUser({ req, res });
  if (!auth.user) return res.status(auth.status).json({ error: "Sign in to continue." });
  if (!["ADMIN", "RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"].includes(auth.user.role)) return res.status(403).json({ error: "Order history is not available to vendor accounts." });
  if (req.method !== "GET") return methodNotAllowed(res, "GET");
  try {
    const where = isRestaurantRole(auth.user.role)
      ? {
        id: req.query.id,
        restaurantId: auth.user.restaurantId,
        ...(auth.user.role === "BRANCH_MANAGER" ? { branchId: auth.user.branchId } : {}),
        ...(auth.user.role === "KITCHEN_MANAGER" ? { kitchenId: auth.user.kitchenId } : {})
      }
      : { id: req.query.id };
    const order = await prisma.order.findFirst({
      where,
      include: {
        auditEvents: { include: { actor: { select: { name: true } } }, orderBy: { createdAt: "desc" } },
        revisions: { include: { actor: { select: { name: true } } }, orderBy: { createdAt: "desc" } }
      }
    });
    if (!order) return res.status(404).json({ error: "Order not found." });
    const revisions = order.revisions.map(revision => {
      if (auth.user.role === "ADMIN") return revision;
      const snapshot = revision.snapshot;
      const safeItems = snapshot.items.map(item => {
        const { vendorId, ...safeItem } = item;
        if (canSeeRestaurantPrices(auth.user.role)) return safeItem;
        const privatePriceFields = ["vendorPrice", "marginType", "marginValue", "discountType", "discountValue", "unitPrice"];
        return Object.fromEntries(Object.entries(safeItem).filter(([key]) => !privatePriceFields.includes(key)));
      });
      return {
        ...revision,
        snapshot: {
          status: snapshot.status,
          items: safeItems
        }
      };
    });
    const auditEvents = order.auditEvents.map(event => ({
      id: event.id,
      action: event.action,
      details: auth.user.role === "ADMIN" ? event.details : "",
      actorName: event.actor?.name || "System",
      createdAt: event.createdAt
    }));
    return res.status(200).json({ auditEvents, revisions });
  } catch (error) {
    return serverError(res, error);
  }
}
