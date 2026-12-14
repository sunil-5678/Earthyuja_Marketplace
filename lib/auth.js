import CredentialsProvider from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import { getServerSession } from "next-auth/next";
import { prisma } from "./prisma";
import { normalizePhoneNumber } from "./phone";

export const authOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Email and password",
      credentials: {
        identifier: { label: "Email, phone, or username", type: "text" },
        password: { label: "Password", type: "password" }
      },
      async authorize(credentials) {
        if (!credentials?.identifier || !credentials?.password) return null;
        const identifier = credentials.identifier.trim();
        const normalizedPhone = normalizePhoneNumber(identifier);
        const user = await prisma.user.findFirst({
          where: {
            OR: [
              { email: identifier.toLowerCase() },
              { username: identifier },
              { phone: identifier },
              { phone: normalizedPhone }
            ]
          }
        });
        if (!user || !(await compare(credentials.password, user.passwordHash))) return null;
        return { id: user.id, name: user.name, email: user.email };
      }
    })
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) token.sub = user.id;
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) session.user.id = token.sub;
      return session;
    }
  }
};

export async function getCurrentUser(context) {
  const session = await getServerSession(context.req, context.res, authOptions);
  if (!session?.user?.id) return null;
  return prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, username: true, email: true, phone: true, role: true, restaurantId: true, vendorId: true, branchId: true, kitchenId: true, mustChangePassword: true }
  });
}

export async function requireUser(context, roles) {
  const user = await getCurrentUser(context);
  if (!user) return { user: null, status: 401 };
  if (roles && !roles.includes(user.role)) return { user: null, status: 403 };
  if (["RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"].includes(user.role) && !user.restaurantId) return { user: null, status: 403 };
  if (user.role === "VENDOR" && !user.vendorId) return { user: null, status: 403 };
  return { user, status: 200 };
}

export function methodNotAllowed(res, methods) {
  res.setHeader("Allow", methods);
  return res.status(405).json({ error: "Method not allowed." });
}
