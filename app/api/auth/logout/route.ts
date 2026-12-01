export function POST() {
  return Response.json({ success: true }, { headers: { "Set-Cookie": "campusyar_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0" } });
}
