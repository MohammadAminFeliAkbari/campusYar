import { jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { getRepairReports, submitRepairReport } from "@/modules/reports/service";
import { repairReportSchema } from "@/modules/reports/schemas";

export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const { id } = await context.params;
    const input = repairReportSchema.parse(await parseJson(request));
    return submitRepairReport(user, id, input, request.headers.get("Idempotency-Key") ?? "");
  }, 201);
}

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => getRepairReports(await authenticateRequest(request), (await context.params).id));
}
