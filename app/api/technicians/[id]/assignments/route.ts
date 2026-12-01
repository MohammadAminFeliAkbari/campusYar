import { jsonRoute } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { getTechnicianAssignments } from "@/modules/technicians/service";

export function GET(request: Request, context: { params: Promise<{ id: string }> }) { return jsonRoute(async () => getTechnicianAssignments(await authenticateRequest(request), (await context.params).id)); }
