import { listDatasets } from "../../../src/lib/datasets/server";

export const runtime = "nodejs";
export async function GET() {
  try { return Response.json({ datasets: await listDatasets() }, { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ error: "Dataset directory is missing or not configured. Set DATASET_ROOT on the Technician Client server." }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
}
