import { openApiDocument } from "@/modules/openapi/openapi";

export function GET() {
  return Response.json(openApiDocument);
}
