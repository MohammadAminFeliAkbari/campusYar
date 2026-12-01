import { jsonRoute, parseJson } from "@/lib/server/api";
import { login } from "@/modules/auth/service";
import { loginSchema } from "@/modules/auth/schemas";

export function POST(request: Request) {
  return jsonRoute(async () => login(loginSchema.parse(await parseJson(request))));
}
