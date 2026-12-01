import { jsonRoute, parseJson } from "@/lib/server/api";
import { register } from "@/modules/auth/service";
import { registerSchema } from "@/modules/auth/schemas";

export function POST(request: Request) {
  return jsonRoute(async () => {
    const result = await register(registerSchema.parse(await parseJson(request)));
    return Response.json(result, { status: 201, headers: { "Set-Cookie": `campusyar_session=${result.token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600${process.env.NODE_ENV === "production" ? "; Secure" : ""}` } });
  }, 201);
}
