import { jsonRoute, parseJson } from "@/lib/server/api";
import { login } from "@/modules/auth/service";
import { loginSchema } from "@/modules/auth/schemas";

export function POST(request: Request) {
  return jsonRoute(async () => {
    const result = await login(loginSchema.parse(await parseJson(request)));
    return Response.json(result, { headers: { "Set-Cookie": `campusyar_session=${result.token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600${process.env.NODE_ENV === "production" ? "; Secure" : ""}` } });
  });
}
