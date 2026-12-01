export type UserRole = "REPORTER" | "TECHNICIAN" | "SUPERVISOR";
export type RequestStatus = "OPEN" | "ASSIGNED" | "IN_PROGRESS" | "RESOLVED" | "CANCELED";
export type RequestPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

export interface ApiErrorDto { error: { code: string; message: string; details?: unknown } }
export interface TechnicianRequestDto { id: string; title: string; description: string; building: string; room: string | null; status: RequestStatus; priority: RequestPriority; createdAt: string; updatedAt: string }
