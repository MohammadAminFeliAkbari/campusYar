import { jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { changeUserRoleSchema } from "@/modules/users/schemas";
import { changeUserRoleToTechnician } from "@/modules/users/service";

export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => changeUserRoleToTechnician(
    await authenticateRequest(request),
    (await context.params).id,
    changeUserRoleSchema.parse(await parseJson(request)),
  ));
}
