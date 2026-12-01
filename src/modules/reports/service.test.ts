import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "@/modules/auth/authorization";
import { createIdempotentRepairReport, findAssignedRequest } from "./repository";
import { submitRepairReport } from "./service";

vi.mock("./repository", () => ({ createIdempotentRepairReport: vi.fn(), findAssignedRequest: vi.fn() }));

const technician = { id: "tech-user", role: "TECHNICIAN", technicianId: "tech-1" } as AuthenticatedUser;

describe("repair report authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createIdempotentRepairReport).mockResolvedValue({ conflict: false, replay: false, report: { id: "report-1" } } as never);
  });

  it("allows only the technician assigned to an open reportable request", async () => {
    vi.mocked(findAssignedRequest).mockResolvedValue({
      id: "request-1", status: "IN_PROGRESS", technician: { userId: technician.id },
    } as never);
    const result = await submitRepairReport(technician, "request-1", {
      summary: "Replaced the fixture", partsUsed: [],
    }, "retry-1");
    expect(result).toEqual({ id: "report-1" });
    expect(createIdempotentRepairReport).toHaveBeenCalledWith(expect.objectContaining({ authorId: technician.id, key: "retry-1" }));

    vi.mocked(findAssignedRequest).mockResolvedValue({
      id: "request-1", status: "IN_PROGRESS", technician: { userId: "other-user" },
    } as never);
    await expect(submitRepairReport(technician, "request-1", {
      summary: "Forged report", partsUsed: [],
    }, "retry-2")).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("returns a conflict when an idempotency key is reused for another payload", async () => {
    vi.mocked(findAssignedRequest).mockResolvedValue({
      id: "request-1", status: "IN_PROGRESS", technician: { userId: technician.id },
    } as never);
    vi.mocked(createIdempotentRepairReport).mockResolvedValue({ conflict: true } as never);
    await expect(submitRepairReport(technician, "request-1", {
      summary: "Different report", partsUsed: [],
    }, "retry-1")).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
  });
});
