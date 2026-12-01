import { z } from "zod";

export const repairReportSchema = z.object({
  summary: z.string().trim().min(5).max(5000),
  partsUsed: z.array(z.string().trim().min(1).max(120)).max(100).default([]),
  laborMinutes: z.number().int().min(0).max(100_000).optional(),
}).strict();

export type RepairReportInput = z.infer<typeof repairReportSchema>;
