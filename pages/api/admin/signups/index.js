import { z } from "zod";
import { badRequest, serverError } from "../../../../lib/api";
import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";

const decisionSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(["APPROVE", "REJECT"]),
  reviewNote: z.string().trim().max(500).optional().default("")
}).strict();

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  try {
    if (req.method === "GET") {
      const requests = await prisma.signupRequest.findMany({
        select: {
          id: true,
          kind: true,
          name: true,
          businessName: true,
          location: true,
          phone: true,
          email: true,
          status: true,
          reviewNote: true,
          createdAt: true,
          reviewedAt: true
        },
        orderBy: [{ status: "asc" }, { createdAt: "asc" }]
      });
      return res.status(200).json({ requests });
    }
    if (req.method !== "POST") return methodNotAllowed(res, "GET, POST");
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);

    const signup = await prisma.signupRequest.findUnique({ where: { id: parsed.data.id } });
    if (!signup) return res.status(404).json({ error: "Signup request not found." });
    if (signup.status !== "PENDING") return res.status(409).json({ error: "This signup request has already been reviewed." });

    const reviewedAt = new Date();
    const result = await prisma.$transaction(async tx => {
      const claim = await tx.signupRequest.updateMany({
        where: { id: signup.id, status: "PENDING" },
        data: {
          status: parsed.data.decision === "APPROVE" ? "APPROVED" : "REJECTED",
          reviewerId: auth.user.id,
          reviewedAt,
          reviewNote: parsed.data.reviewNote
        }
      });
      if (!claim.count) return { status: 409, error: "This signup request has already been reviewed." };
      if (parsed.data.decision === "REJECT") {
        await tx.auditEvent.create({ data: { actorId: auth.user.id, action: "SIGNUP_REJECTED", details: signup.id } });
        return { status: 200, decision: "REJECTED" };
      }

      if (signup.kind === "RESTAURANT") {
        const restaurant = await tx.restaurant.create({
          data: {
            name: signup.businessName,
            location: signup.location,
            phone: signup.phone,
            email: signup.email,
            branches: {
              create: { name: "Main Branch", location: signup.location, isDefault: true }
            },
            kitchens: {
              create: { name: "Meal" }
            },
            users: {
              create: {
                name: signup.name,
                username: signup.username,
                email: signup.email,
                phone: signup.phone,
                passwordHash: signup.passwordHash,
                role: "RESTAURANT_OWNER"
              }
            }
          },
          include: {
            branches: { where: { isDefault: true }, select: { id: true } },
            kitchens: { where: { name: "Meal" }, select: { id: true } }
          }
        });
        const branch = restaurant.branches[0];
        const kitchen = restaurant.kitchens[0];
        if (!branch || !kitchen) throw new Error("Restaurant signup was created without its default branch or kitchen.");
        await tx.kitchen.update({ where: { id: kitchen.id }, data: { branchId: branch.id } });
        await tx.auditEvent.create({
          data: { actorId: auth.user.id, action: "RESTAURANT_SIGNUP_APPROVED", details: `${signup.id}: ${restaurant.id}:${branch.id}` }
        });
      } else {
        const vendor = await tx.vendor.create({
          data: {
            name: signup.businessName,
            location: signup.location,
            phone: signup.phone,
            email: signup.email,
            users: {
              create: {
                name: signup.name,
                username: signup.username,
                email: signup.email,
                phone: signup.phone,
                passwordHash: signup.passwordHash,
                role: "VENDOR"
              }
            }
          }
        });
        await tx.auditEvent.create({ data: { actorId: auth.user.id, action: "VENDOR_SIGNUP_APPROVED", details: `${signup.id}: ${vendor.id}` } });
      }
      return { status: 200, decision: "APPROVED" };
    }, { maxWait: 5000, timeout: 20000 });

    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.status(200).json({ status: result.decision });
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ error: "A user or business account already uses one of those details." });
    if (error.code === "P2028") return res.status(503).json({ error: "Signup approval timed out before it could finish. Refresh the request status before retrying." });
    return serverError(res, error);
  }
}
