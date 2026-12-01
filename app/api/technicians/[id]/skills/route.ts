import { jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { addSkills, skillsSchema, updateSkills } from "@/modules/technicians/service";

export function PUT(request: Request, context: { params: Promise<{ id: string }> }) { return jsonRoute(async () => updateSkills(await authenticateRequest(request), (await context.params).id, skillsSchema.parse(await parseJson(request)))); }
export function POST(request: Request, context: { params: Promise<{ id: string }> }) { return jsonRoute(async () => addSkills(await authenticateRequest(request), (await context.params).id, skillsSchema.parse(await parseJson(request)))); }
