import { z } from "zod";

export const requestStatusSchema = z.enum(["OPEN", "ASSIGNED", "IN_PROGRESS", "RESOLVED", "CANCELED"]);
export const requestPrioritySchema = z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]);
export const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) }).strict();
