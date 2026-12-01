import { jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { skillsSchema, updateSkills } from "@/modules/technicians/service";

export function PUT(request: Request, context: { params: Promise<{ id: string }> }) { return jsonRoute(async () => updateSkills(await authenticateRequest(request), (await context.params).id, skillsSchema.parse(await parseJson(request)))); }
