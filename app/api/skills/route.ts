import { jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { createSkill, createSkillSchema, listSkills } from "@/modules/skills/service";

export function GET(request: Request) {
  return jsonRoute(async () => listSkills(await authenticateRequest(request)));
}

export function POST(request: Request) {
  return jsonRoute(async () => createSkill(
    await authenticateRequest(request),
    createSkillSchema.parse(await parseJson(request)),
  ), 201);
}
