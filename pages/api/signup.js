import { hash } from "bcryptjs";
import { z } from "zod";
import { badRequest, serverError } from "../../lib/api";
import { methodNotAllowed } from "../../lib/auth";
import { prisma } from "../../lib/prisma";

const signupSchema = z.object({
  kind: z.enum(["RESTAURANT", "VENDOR"]),
  name: z.string().trim().min(2).max(120),
  businessName: z.string().trim().min(2).max(120),
  location: z.string().trim().min(3).max(300),
  phone: z.string().trim().min(8).max(20),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  password: z.string().min(12).max(128)
}).strict();

export default async function handler(req, res) {
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);

  try {
    const data = parsed.data;
    const phone = data.phone.replace(/[()\s-]/g, "");
    const email = data.email ? data.email.toLowerCase() : null;
    const [existingUser, duplicateRequest] = await Promise.all([
      prisma.user.findFirst({
        where: { OR: [{ phone }, ...(email ? [{ email }] : [])] },
        select: { id: true }
      }),
      prisma.signupRequest.findFirst({
        where: {
          status: "PENDING",
          OR: [{ phone }, ...(email ? [{ email }] : [])]
        },
        select: { id: true }
      })
    ]);
    if (existingUser || duplicateRequest) return res.status(409).json({ error: "An account or pending signup already uses that phone or email." });

    await prisma.signupRequest.create({
      data: {
        kind: data.kind,
        name: data.name,
        businessName: data.businessName,
        location: data.location,
        phone,
        email,
        passwordHash: await hash(data.password, 12)
      }
    });
    return res.status(201).json({ submitted: true });
  } catch (error) {
    return serverError(res, error);
  }
}
