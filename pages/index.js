import { getServerSession } from "next-auth/next";
import FieldworkApp from "../components/FieldworkApp";
import { authOptions } from "../lib/auth";
import { prisma } from "../lib/prisma";

export async function getServerSideProps(context) {
  const session = await getServerSession(context.req, context.res, authOptions);
  if (!session?.user?.id) {
    return { redirect: { destination: "/login", permanent: false } };
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      restaurantId: true,
      vendorId: true,
      mustChangePassword: true,
      restaurant: { select: { name: true } },
      vendor: { select: { name: true } }
    }
  });
  if (!user) return { redirect: { destination: "/login", permanent: false } };

  return {
    props: {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        restaurantId: user.restaurantId,
        vendorId: user.vendorId,
        mustChangePassword: user.mustChangePassword,
        organizationName: user.restaurant?.name || user.vendor?.name || "Platform admin"
      }
    }
  };
}

export default function Home({ user }) {
  return <FieldworkApp user={user} />;
}
