import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authApi, TechnicianApiError, type TechnicianUser } from "../api/client";
import { getOfflineDatabase } from "./database/offline-db";
import { cacheTechnicianProfile, loadTechnicianSession } from "./session";

const user: TechnicianUser = { id: "tech-1", email: "tech@example.test", name: "Offline Technician", role: "TECHNICIAN", technicianId: "technician-1" };

beforeEach(async () => {
  const db = getOfflineDatabase();
  if (!db.isOpen()) await db.open();
  await Promise.all([db.metadata.clear(), db.userProfile.clear(), db.operations.clear()]);
  vi.spyOn(authApi, "me").mockRejectedValue(new TypeError("Failed to fetch"));
});
afterEach(() => { vi.restoreAllMocks(); });

describe("cached technician session", () => {
  it("opens the local session when the backend cannot be reached", async () => {
    await cacheTechnicianProfile(user);
    await expect(loadTechnicianSession()).resolves.toEqual({ user });
  });

  it("keeps the cached local session and queue when the server requests reauthentication", async () => {
    await cacheTechnicianProfile(user);
    await getOfflineDatabase().operations.put({ id: "pending-1", operationId: "pending-1", userId: user.id, type: "CREATE_REPAIR_REPORT", payload: {}, createdAt: new Date().toISOString(), idempotencyKey: "stable-key", retryCount: 0, state: "PENDING" });
    vi.spyOn(authApi, "me").mockRejectedValue(new TechnicianApiError("Unauthorized", 401));
    await expect(loadTechnicianSession()).resolves.toEqual({ user });
    expect(await getOfflineDatabase().operations.get("pending-1")).toMatchObject({ state: "PENDING", idempotencyKey: "stable-key" });
  });

  it("still requires login when there is no cached technician profile", async () => {
    await expect(loadTechnicianSession()).rejects.toThrow("Failed to fetch");
  });
});
