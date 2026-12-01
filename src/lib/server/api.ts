import "server-only";

import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function parseJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON");
  }
}

export async function jsonRoute<T>(operation: () => Promise<T>, successStatus = 200) {
  try {
    const result = await operation();
    return Response.json(result, { status: successStatus });
  } catch (error) {
    if (error instanceof ApiError) {
      return Response.json(
        { error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } },
        { status: error.status },
      );
    }

    if (error instanceof ZodError) {
      return Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Request validation failed", details: error.issues } },
        { status: 400 },
      );
    }

    console.error("Unhandled API error", error);
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } }, { status: 500 });
  }
}
