import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma/client";

async function main() {
  const email = process.env.SUPERVISOR_EMAIL?.trim().toLowerCase();
  const name = process.env.SUPERVISOR_NAME?.trim();
  const password = process.env.SUPERVISOR_PASSWORD;
  const connectionString = process.env.DATABASE_URL;

  if (!email || !name || !password) {
    throw new Error("SUPERVISOR_EMAIL, SUPERVISOR_NAME, and SUPERVISOR_PASSWORD must be set before seeding.");
  }
  const passwordBytes = new TextEncoder().encode(password).length;
  if (passwordBytes < 12 || passwordBytes > 72) {
    throw new Error("SUPERVISOR_PASSWORD must be 12–72 UTF-8 bytes long.");
  }
  if (!connectionString) throw new Error("DATABASE_URL is required.");

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const passwordHash = await hash(password, 12);
    await prisma.user.upsert({
      where: { email },
      create: { email, name, passwordHash, role: "SUPERVISOR" },
      update: { name, passwordHash, role: "SUPERVISOR" },
    });
    console.info(`Supervisor user seeded: ${email}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Database seeding failed:", error);
  process.exitCode = 1;
});
