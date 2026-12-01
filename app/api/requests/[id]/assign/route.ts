import { jsonRoute } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { assignNearestEligibleTechnician } from "@/modules/assignment/service";

export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const { id } = await context.params;
    return assignNearestEligibleTechnician(user, id);
  });
}
