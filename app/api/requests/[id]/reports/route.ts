import { ApiError, jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { getRepairReports, submitRepairReport } from "@/modules/reports/service";
import { repairReportSchema } from "@/modules/reports/schemas";

export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const { id } = await context.params;
    const input = repairReportSchema.parse(await parseJson(request));
    const key = request.headers.get("Idempotency-Key") ?? "";
    const requestId = request.headers.get("X-Request-ID")?.trim();
    if (!requestId || requestId.length > 200) throw new ApiError(400, "REQUEST_ID_REQUIRED", "A valid X-Request-ID header is required");
    const report = await submitRepairReport(user, id, input, key);
    return Response.json(report, { status: 201, headers: { "X-Request-ID": requestId } });
  }, 201);
}

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => getRepairReports(await authenticateRequest(request), (await context.params).id));
}
