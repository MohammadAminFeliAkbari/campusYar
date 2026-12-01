import { z } from "zod";

export const createMaintenanceRequestSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(5000),
  building: z.string().trim().min(1).max(120),
  room: z.string().trim().max(80).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  requiredSkillIds: z.array(z.string().min(1)).max(20).default([]),
}).strict().refine((input) => new Set(input.requiredSkillIds).size === input.requiredSkillIds.length, {
  message: "Required skill IDs must be unique",
  path: ["requiredSkillIds"],
});

export const requestListQuerySchema = z.object({
  status: z.enum(["OPEN", "ASSIGNED", "IN_PROGRESS", "RESOLVED", "CANCELED"]).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  building: z.string().trim().max(120).optional(),
  search: z.string().trim().max(160).optional(),
  technicianId: z.string().min(1).optional(),
  reporterId: z.string().min(1).optional(),
  createdFrom: z.iso.datetime().optional(),
  createdTo: z.iso.datetime().optional(),
  sortBy: z.enum(["createdAt", "updatedAt", "priority", "status"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).refine((filters) => !filters.createdFrom || !filters.createdTo || filters.createdFrom <= filters.createdTo, {
  message: "createdFrom must be earlier than or equal to createdTo",
  path: ["createdFrom"],
});

const versionFields = {
  baseVersion: z.number().int().positive().optional(),
  base_version: z.number().int().positive().optional(),
};

function exactlyOneVersion<T extends { baseVersion?: number; base_version?: number }>(value: T) {
  return (value.baseVersion === undefined) !== (value.base_version === undefined);
}
function normalizeVersion<T extends { baseVersion?: number; base_version?: number }>(value: T) {
  const { baseVersion, base_version, ...rest } = value;
  return { ...rest, baseVersion: baseVersion ?? base_version! };
}

export const updateRequestStatusSchema = z.object({
  status: z.enum(["IN_PROGRESS", "RESOLVED", "CANCELED"]),
  ...versionFields,
}).strict().refine(exactlyOneVersion, "Provide exactly one of baseVersion or base_version").transform(normalizeVersion);

export const updateRequestSchema = z.object({
  ...versionFields,
  title: z.string().trim().min(3).max(160).optional(),
  description: z.string().trim().min(10).max(5000).optional(),
  building: z.string().trim().min(1).max(120).optional(),
  room: z.string().trim().max(80).nullable().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  requiredSkillIds: z.array(z.string().min(1)).max(20).optional(),
}).strict().refine(exactlyOneVersion, "Provide exactly one of baseVersion or base_version").refine((input) => Object.keys(input).some((key) => key !== "base_version" && key !== "baseVersion"), {
  message: "At least one request field must be updated",
}).refine((input) => (input.latitude === undefined) === (input.longitude === undefined), {
  message: "Latitude and longitude must be updated together",
}).transform(normalizeVersion);

export type CreateMaintenanceRequestInput = z.infer<typeof createMaintenanceRequestSchema>;
