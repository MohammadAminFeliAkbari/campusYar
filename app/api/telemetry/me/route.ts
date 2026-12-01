import { jsonRoute } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { getMyTelemetry } from "@/modules/telemetry/service";

export function GET(request: Request) {
  return jsonRoute(async () => getMyTelemetry(await authenticateRequest(request)));
}
