import { parseChunkQuery, readDatasetChunk } from "../../../../../src/lib/datasets/server";

export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ datasetId: string }> }) {
  try {
    const { datasetId } = await context.params; const { offset, limit } = parseChunkQuery(new URL(request.url));
    return Response.json(await readDatasetChunk(datasetId, offset, limit), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { const message = error instanceof Error ? error.message : "Dataset unavailable"; return Response.json({ error: message }, { status: message.includes("not configured or is missing") ? 503 : 400, headers: { "Cache-Control": "no-store" } }); }
}
