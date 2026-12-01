import { jsonRoute } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { getTechnician } from "@/modules/technicians/service";

export function GET(request: Request, context: { params: Promise<{ id: string }> }) { return jsonRoute(async () => getTechnician(await authenticateRequest(request), (await context.params).id)); }
