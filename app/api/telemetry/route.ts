import { ApiError, jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { ingestTechnicianTelemetry } from "@/modules/telemetry/service";
import { telemetrySchema } from "@/modules/telemetry/schemas";

export function POST(request: Request) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const input = telemetrySchema.parse(await parseJson(request));
    const key = request.headers.get("Idempotency-Key") ?? undefined;
    const requestId = request.headers.get("X-Request-ID");
    if (key && !requestId) throw new ApiError(400, "REQUEST_ID_REQUIRED", "X-Request-ID is required when Idempotency-Key is provided");
    const result = await ingestTechnicianTelemetry(user, input, key);
    return requestId ? Response.json(result, { status: 201, headers: { "X-Request-ID": requestId } }) : result;
  }, 201);
}
