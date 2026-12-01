import { jsonRoute } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { listTechnicians } from "@/modules/technicians/service";

export function GET(request: Request) { return jsonRoute(async () => listTechnicians(await authenticateRequest(request))); }
