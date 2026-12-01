import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/server/prisma";

export async function executeIdempotent<T>(input: {
  key: string;
  scope: string;
  requestHash: string;
  expiresAt: Date;
  successStatus?: number;
  execute: (tx: Prisma.TransactionClient) => Promise<T>;
}) {
  return prisma.$transaction(async (tx) => {
    // The database key is globally unique, so serialize on the key alone even
    // when the same key is presented concurrently under different scopes.
    await tx.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${input.key}))`);
    const previous = await tx.idempotencyRecord.findUnique({ where: { key: input.key } });
    if (previous && previous.expiresAt > new Date()) {
      if (previous.scope !== input.scope || previous.requestHash !== input.requestHash) return { conflict: true as const };
      if (previous.response !== null) return { conflict: false as const, replay: true as const, response: previous.response as T, statusCode: previous.statusCode ?? 200 };
      return { conflict: true as const };
    }
    if (previous) await tx.idempotencyRecord.delete({ where: { key: input.key } });
    const value = await input.execute(tx);
    const response = JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
    await tx.idempotencyRecord.create({ data: {
      key: input.key, scope: input.scope, requestHash: input.requestHash, response, statusCode: input.successStatus ?? 200, expiresAt: input.expiresAt,
    } });
    return { conflict: false as const, replay: false as const, response: value, statusCode: input.successStatus ?? 200 };
  });
}
