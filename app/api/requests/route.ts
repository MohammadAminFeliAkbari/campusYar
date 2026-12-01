import { authenticateRequest } from "@/modules/auth/authorization";
import { createMaintenanceRequest, listMaintenanceRequests } from "@/modules/requests/service";
import { createMaintenanceRequestSchema, requestListQuerySchema } from "@/modules/requests/schemas";
import { jsonRoute, parseJson } from "@/lib/server/api";

export function POST(request: Request) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const input = createMaintenanceRequestSchema.parse(await parseJson(request));
    return createMaintenanceRequest(user, input);
  }, 201);
}

export function GET(request: Request) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const filters = requestListQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return listMaintenanceRequests(user, filters);
  });
}
