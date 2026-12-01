import { jsonRoute } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { getStatisticsOverview } from "@/modules/statistics/service";

export function GET(request: Request) { return jsonRoute(async () => getStatisticsOverview(await authenticateRequest(request))); }
