import { jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { availabilitySchema, updateAvailability } from "@/modules/technicians/service";

export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) { return jsonRoute(async () => updateAvailability(await authenticateRequest(request), (await context.params).id, availabilitySchema.parse(await parseJson(request)))); }
