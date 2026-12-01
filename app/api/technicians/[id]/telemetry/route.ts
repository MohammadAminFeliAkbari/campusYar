import { jsonRoute } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { getTechnicianTelemetry } from "@/modules/telemetry/service";

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => getTechnicianTelemetry(await authenticateRequest(request), (await context.params).id));
}
