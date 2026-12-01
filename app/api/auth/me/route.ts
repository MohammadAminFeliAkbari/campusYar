import { jsonRoute } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";

export function GET(request: Request) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    return { user: { id: user.id, email: user.email, name: user.name, role: user.role, technicianId: user.technicianId } };
  });
}
