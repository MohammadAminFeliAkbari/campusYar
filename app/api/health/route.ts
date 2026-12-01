import { getHealthStatus } from "@/modules/health/service";

export function GET() {
  return Response.json(getHealthStatus());
}
