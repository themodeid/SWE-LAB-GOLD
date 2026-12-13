import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const seedUsers: Array<{
    email: string;
    name: string;
    role: Role;
    password: string;
  }> = [
    {
      email: "adam@swe-lab.local",
      name: "Adam",
      role: Role.ADMIN,
      password: process.env.SEED_ADMIN_PASSWORD || "admin123",
    },
    {
      email: "budi@swe-lab.local",
      name: "Budi",
      role: Role.USER,
      password: process.env.SEED_USER_PASSWORD || "user123",
    },
  ];

  for (const item of seedUsers) {
    const passwordHash = await bcrypt.hash(item.password, 10);

    const user = await prisma.user.upsert({
      where: { email: item.email },
      update: { name: item.name, role: item.role, passwordHash },
      create: {
        email: item.email,
        passwordHash,
        name: item.name,
        role: item.role,
        wallet: {
          create: { balance: 0 },
        },
      },
      include: { wallet: true },
    });

    if (!user.wallet) {
      await prisma.wallet.create({
        data: { userId: user.id, balance: 0 },
      });
    }

    console.log(
      `Seeded ${user.role} ${user.email} | walletId=${user.wallet?.id}`
    );
  }
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
