import { jsonRoute } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { listSkills } from "@/modules/skills/service";

export function GET(request: Request) {
  return jsonRoute(async () => listSkills(await authenticateRequest(request)));
}
