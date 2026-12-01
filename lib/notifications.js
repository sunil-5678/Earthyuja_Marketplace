import { prisma } from "./prisma";

export async function notifyOrder({
  orderId,
  eventType,
  title,
  actorId,
  audience,
  message,
  additionalVendorIds = []
}) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      reference: true,
      restaurantId: true,
      branchId: true,
      kitchenId: true,
      items: { select: { vendorId: true } }
    }
  });
  if (!order) throw new Error(`Cannot create notification for missing order ${orderId}.`);

  const vendorIds = [...new Set([
    ...order.items.map(item => item.vendorId).filter(Boolean),
    ...additionalVendorIds.filter(Boolean)
  ])];
  const conditions = [];
  if (audience.includes("ADMIN")) conditions.push({ role: "ADMIN" });
  if (audience.includes("RESTAURANT")) {
    conditions.push(
      { role: { in: ["RESTAURANT", "RESTAURANT_OWNER"] }, restaurantId: order.restaurantId },
      { role: "KITCHEN_MANAGER", restaurantId: order.restaurantId, kitchenId: order.kitchenId }
    );
    if (order.branchId) conditions.push({ role: "BRANCH_MANAGER", restaurantId: order.restaurantId, branchId: order.branchId });
  }
  if (audience.includes("VENDOR") && vendorIds.length) {
    conditions.push({ role: "VENDOR", vendorId: { in: vendorIds } });
  }
  if (!conditions.length) return;

  const recipients = await prisma.user.findMany({
    where: { OR: conditions },
    select: { id: true, role: true }
  });
  const notifications = recipients
    .filter(recipient => recipient.id !== actorId)
    .map(recipient => ({
      userId: recipient.id,
      orderId,
      eventType,
      title,
      message: message[recipient.role] || message.RESTAURANT
    }))
    .filter(notification => notification.message);

  if (notifications.length) await prisma.notification.createMany({ data: notifications });
}

export async function notifyOrderSafely(options) {
  try {
    await notifyOrder(options);
    return true;
  } catch (error) {
    console.error("Order update was saved, but its in-app notification could not be created.", error);
    return false;
  }
}
