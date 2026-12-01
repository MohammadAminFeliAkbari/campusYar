import { z } from "zod";

export const changeUserRoleSchema = z.object({ role: z.literal("TECHNICIAN") }).strict();
