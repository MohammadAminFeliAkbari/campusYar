import { jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { ingestTechnicianTelemetry } from "@/modules/telemetry/service";
import { telemetrySchema } from "@/modules/telemetry/schemas";

export function POST(request: Request) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const input = telemetrySchema.parse(await parseJson(request));
    return ingestTechnicianTelemetry(user, input);
  }, 201);
}
