import { getDataset } from "../../../../src/lib/datasets/server";

export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ datasetId: string }> }) {
  const { datasetId } = await context.params;
  try { return Response.json({ dataset: await getDataset(datasetId) }, { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { const message = error instanceof Error ? error.message : "Dataset unavailable"; return Response.json({ error: message }, { status: message.includes("not configured or is missing") ? 503 : 404, headers: { "Cache-Control": "no-store" } }); }
}
