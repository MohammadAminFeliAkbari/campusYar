import { jsonRoute, parseJson } from "@/lib/server/api";
import { register } from "@/modules/auth/service";
import { registerSchema } from "@/modules/auth/schemas";

export function POST(request: Request) {
  return jsonRoute(async () => register(registerSchema.parse(await parseJson(request))), 201);
}
