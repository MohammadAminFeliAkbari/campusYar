import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "@/modules/auth/authorization";
import { findRequestForStatus, updateStatusWithVersion } from "./repository";
import { canTransitionStatus, updateMaintenanceRequestStatus } from "./service";

vi.mock("./repository", () => ({
  findRequestForStatus: vi.fn(),
  updateStatusWithVersion: vi.fn(),
}));

const reporter = { id: "reporter-1", role: "REPORTER", technicianId: null } as AuthenticatedUser;
const current = {
  id: "request-1", reporterId: "reporter-1", technicianId: null, status: "OPEN", version: 4,
};

describe("request status concurrency and ownership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(findRequestForStatus).mockResolvedValue(current as never);
  });

  it("returns a conflict with the latest request when the base version is stale", async () => {
    await expect(updateMaintenanceRequestStatus(reporter, "request-1", {
      status: "CANCELLED", base_version: 3,
    })).rejects.toMatchObject({
      status: 409,
      code: "VERSION_CONFLICT",
      details: { latest: current },
    });
    expect(updateStatusWithVersion).not.toHaveBeenCalled();
  });

  it("prevents a reporter from changing another user's request", async () => {
    vi.mocked(findRequestForStatus).mockResolvedValue({ ...current, reporterId: "someone-else" } as never);
    await expect(updateMaintenanceRequestStatus(reporter, "request-1", {
      status: "CANCELLED", base_version: 4,
    })).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("allows only the assigned technician to advance work and reserves resolution for technicians", () => {
    expect(canTransitionStatus("TECHNICIAN", "ASSIGNED", "IN_PROGRESS")).toBe(true);
    expect(canTransitionStatus("TECHNICIAN", "IN_PROGRESS", "RESOLVED")).toBe(true);
    expect(canTransitionStatus("SUPERVISOR", "IN_PROGRESS", "RESOLVED")).toBe(false);
    expect(canTransitionStatus("REPORTER", "OPEN", "RESOLVED")).toBe(false);
  });

});
