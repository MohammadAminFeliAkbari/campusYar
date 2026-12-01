import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "@/modules/auth/authorization";
import {
  assignIfOpen,
  countOpenJobs,
  findAvailableTechnicians,
  getAssignedRequest,
  getRequestForAssignment,
  lockTechnicians,
  withAssignmentTransaction,
} from "./repository";
import { assignNearestEligibleTechnician, distanceMeters } from "./service";

vi.mock("./repository", () => ({
  assignIfOpen: vi.fn(),
  countOpenJobs: vi.fn(),
  findAvailableTechnicians: vi.fn(),
  getAssignedRequest: vi.fn(),
  getRequestForAssignment: vi.fn(),
  lockTechnicians: vi.fn(),
  withAssignmentTransaction: vi.fn(),
}));

const supervisor = { id: "supervisor-1", role: "SUPERVISOR", technicianId: null } as AuthenticatedUser;
const point = (id: string, latitude: number, skillIds: string[], recordedAt = new Date()) => ({
  id,
  isAvailable: true,
  skills: skillIds.map((skillId) => ({ skillId })),
  location: { latitude, longitude: 51, accuracyM: 10, recordedAt },
});

describe("technician assignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(withAssignmentTransaction).mockImplementation(async (operation) => operation({} as never));
    vi.mocked(getRequestForAssignment).mockResolvedValue({
      id: "request-1",
      version: 1,
      status: "OPEN",
      priority: "HIGH",
      technicianId: null,
      latitude: 35,
      longitude: 51,
      requiredSkills: [{ skillId: "electrician" }],
    } as never);
    vi.mocked(lockTechnicians).mockResolvedValue(undefined);
    vi.mocked(countOpenJobs).mockResolvedValue(new Map());
    vi.mocked(assignIfOpen).mockResolvedValue({ count: 1 } as never);
    vi.mocked(getAssignedRequest).mockResolvedValue({ id: "request-1", technicianId: "near-available" } as never);
  });

  it("chooses the nearest skilled technician with fewer than three active jobs", async () => {
    vi.mocked(findAvailableTechnicians).mockResolvedValue([
      point("near-full", 35.001, ["electrician"]),
      point("near-available", 35.005, ["electrician"]),
      point("nearest-unskilled", 35.0001, ["plumbing"]),
    ] as never);
    vi.mocked(countOpenJobs).mockResolvedValue(new Map([["near-full", 3], ["near-available", 2]]));

    const result = await assignNearestEligibleTechnician(supervisor, "request-1");
    expect(result).toMatchObject({ request: { id: "request-1", technicianId: "near-available" }, assignment: { technicianId: "near-available", distanceMeters: expect.any(Number) } });
    expect(lockTechnicians).toHaveBeenCalledWith({}, ["near-full", "near-available", "nearest-unskilled"]);
    expect(assignIfOpen).toHaveBeenCalledWith({}, "request-1", 1, "near-available", supervisor.id);
  });

  it("excludes stale GPS locations from urgent assignment", async () => {
    vi.mocked(getRequestForAssignment).mockResolvedValue({
      id: "request-1", version: 1, status: "OPEN", priority: "URGENT", technicianId: null,
      latitude: 35, longitude: 51, requiredSkills: [],
    } as never);
    vi.mocked(findAvailableTechnicians).mockResolvedValue([
      point("stale", 35, [], new Date(Date.now() - 6 * 60_000)),
    ] as never);

    await expect(assignNearestEligibleTechnician(supervisor, "request-1"))
      .rejects.toMatchObject({ status: 409, code: "NO_ELIGIBLE_TECHNICIAN" });
    expect(lockTechnicians).toHaveBeenCalledWith({}, ["stale"]);
  });

  it("calculates zero distance for the same point", () => {
    expect(distanceMeters({ latitude: 35, longitude: 51 }, { latitude: 35, longitude: 51 })).toBe(0);
  });

  it("rejects assignment attempts from non-supervisors", async () => {
    const reporter = { ...supervisor, role: "REPORTER" } as AuthenticatedUser;
    await expect(assignNearestEligibleTechnician(reporter, "request-1"))
      .rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(withAssignmentTransaction).not.toHaveBeenCalled();
  });
});
