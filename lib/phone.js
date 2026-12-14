import { z } from "zod";

export function normalizePhoneNumber(phone) {
  return phone.replace(/[()\s-]/g, "");
}

export const phoneNumberSchema = z.string()
  .trim()
  .min(8)
  .max(20)
  .regex(/^\+?[0-9()\s-]+$/)
  .refine(value => value.replace(/\D/g, "").length >= 8, "Enter a valid phone number.");

export async function isPhoneNumberInUse(prisma, phone) {
  const user = await prisma.user.findFirst({
    where: { phone: normalizePhoneNumber(phone) },
    select: { id: true }
  });
  return Boolean(user);
}
