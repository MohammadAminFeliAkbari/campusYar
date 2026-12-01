import "server-only";

import { createHash } from "node:crypto";
import { ApiError } from "@/lib/server/api";
import { executeIdempotent } from "./repository";

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => JSON.stringify(key) + ":" + canonical(item)).join(",") + "}";
  }
  return JSON.stringify(value);
}

export function hashIdempotentPayload(value: unknown) {
  return createHash("sha256").update(canonical(value)).digest("hex");
}

export async function runIdempotent<T>(input: {
  key: string;
  scope: string;
  payload: unknown;
  successStatus?: number;
  execute: (tx: import("@/generated/prisma/client").Prisma.TransactionClient) => Promise<T>;
}) {
  if (!input.key || input.key.length > 200) throw new ApiError(400, "IDEMPOTENCY_KEY_REQUIRED", "A valid Idempotency-Key header is required");
  const result = await executeIdempotent<T>({
    key: input.key, scope: input.scope, requestHash: hashIdempotentPayload(input.payload),
    expiresAt: new Date(Date.now() + 24 * 60 * 60_000), successStatus: input.successStatus, execute: input.execute,
  });
  if (result.conflict) throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key is already in use with a different payload or incomplete result");
  return { ...result, value: result.response };
}
