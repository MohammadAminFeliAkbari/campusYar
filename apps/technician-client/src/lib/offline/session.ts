import { authApi, TechnicianApiError, type TechnicianUser } from "../api/client";
import { getOfflineDatabase } from "./database/offline-db";
import { setNetworkState } from "./sync";

export async function loadTechnicianSession(): Promise<{ user: TechnicianUser }> {
  const db = getOfflineDatabase();
  try {
    const result = await authApi.me();
    await cacheTechnicianProfile(result.user);
    return result;
  } catch (error) {
    setNetworkState(error instanceof TechnicianApiError && [401, 403].includes(error.status) ? "AUTH_REQUIRED" : typeof navigator !== "undefined" && !navigator.onLine ? "OFFLINE" : "SERVER_UNAVAILABLE");
    const active = await db.metadata.get("active-user") as { value?: string } | undefined;
    const cached = active?.value ? await db.userProfile.get(active.value) : undefined;
    if (cached) return { user: { id: cached.userId, email: cached.email, name: cached.name, role: cached.role as TechnicianUser["role"], technicianId: cached.technicianId } };
    if (error instanceof TechnicianApiError && [401, 403].includes(error.status)) throw error;
    throw error;
  }
}

export async function cacheTechnicianProfile(user: TechnicianUser) {
  const db = getOfflineDatabase();
  await db.transaction("rw", db.metadata, db.userProfile, async () => {
    await db.metadata.put({ id: "offline-profile", user });
    await db.metadata.put({ id: "active-user", value: user.id });
    await db.userProfile.put({ ...user, id: user.id, userId: user.id, cachedAt: new Date().toISOString() });
  });
}

export async function getActiveUserId(): Promise<string | undefined> {
  const active = await getOfflineDatabase().metadata.get("active-user") as { value?: string } | undefined;
  return active?.value;
}

export async function endOfflineSession() {
  const db = getOfflineDatabase();
  await db.transaction("rw", db.metadata, async () => {
    await db.metadata.delete("active-user");
    await db.metadata.delete("offline-profile");
  });
}
