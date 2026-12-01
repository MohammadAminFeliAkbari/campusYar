import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

try {
  const result = await prisma.idempotencyRecord.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  console.info(`Deleted ${result.count} expired idempotency records.`);
} finally {
  await prisma.$disconnect();
}
