import type { TechnicianRequest } from "../../api/client";
import { getOfflineDatabase } from "../database/offline-db";
import type { LocalMission } from "../database/schema";
import { getActiveUserId } from "../session";

export function cacheMission(mission: TechnicianRequest) {
  const db = getOfflineDatabase();
  return getActiveUserId().then((userId) => db.transaction("rw", db.missions, db.operations, async () => {
    const previous = await db.missions.get(mission.id);
    if (previous?.userId && userId && previous.userId !== userId) return;
    const queued = await db.operations.where("aggregateId").equals(mission.id).filter((operation) => operation.state === "PENDING" || operation.state === "SYNCING" || operation.state === "FAILED" || operation.state === "CONFLICT").count();
    await db.missions.put({ ...mission, ...(userId ? { userId } : {}), requiredSkills: mission.requiredSkills ?? [], assignedAt: null, lastSyncedAt: new Date().toISOString(), ...(queued && previous?.localStatus ? { localStatus: previous.localStatus, localUpdatedAt: previous.localUpdatedAt, localSyncState: previous.localSyncState ?? "PENDING" } : {}) });
  })).then(() => getCachedMission(mission.id));
}

export async function cacheMissions(missions: TechnicianRequest[]) {
  const db = getOfflineDatabase();
  const userId = await getActiveUserId();
  await db.transaction("rw", db.missions, db.operations, db.metadata, async () => {
    const syncedAt = new Date().toISOString();
    for (const mission of missions) {
      const previous = await db.missions.get(mission.id);
      const queued = await db.operations.where("aggregateId").equals(mission.id).filter((operation) => operation.state === "PENDING" || operation.state === "SYNCING" || operation.state === "FAILED" || operation.state === "CONFLICT").count();
      if (previous?.userId && userId && previous.userId !== userId) continue;
      await db.missions.put({ ...mission, ...(userId ? { userId } : {}), requiredSkills: mission.requiredSkills ?? [], assignedAt: null, lastSyncedAt: syncedAt, ...(queued && previous?.localStatus ? { localStatus: previous.localStatus, localUpdatedAt: previous.localUpdatedAt, localSyncState: previous.localSyncState ?? "PENDING" } : {}) });
    }
    await db.metadata.put({ id: "last-mission-refresh", value: syncedAt });
  });
  return getCachedMissions();
}

export async function getCachedMission(id: string): Promise<TechnicianRequest | undefined> {
  const mission = await getOfflineDatabase().missions.get(id) as (LocalMission & Partial<TechnicianRequest>) | undefined;
  const userId = await getActiveUserId();
  if (userId && mission?.userId !== userId) return undefined;
  if (!mission) return undefined;
  return { ...mission, status: (mission.localStatus ?? mission.status) as TechnicianRequest["status"], localStatus: mission.localStatus, createdAt: mission.createdAt ?? mission.updatedAt, resolvedAt: mission.resolvedAt ?? null, technicianId: mission.technicianId ?? null, latitude: mission.latitude ?? null, longitude: mission.longitude ?? null, requiredSkills: mission.requiredSkills as TechnicianRequest["requiredSkills"] } as TechnicianRequest;
}

export async function getCachedMissions(): Promise<TechnicianRequest[]> {
  const [all, userId] = await Promise.all([getOfflineDatabase().missions.toArray(), getActiveUserId()]);
  const missions = (all as Array<LocalMission & Partial<TechnicianRequest>>).filter((mission) => !userId || mission.userId === userId);
  return missions.map((mission) => ({ ...mission, status: (mission.localStatus ?? mission.status) as TechnicianRequest["status"], localStatus: mission.localStatus, createdAt: mission.createdAt ?? mission.updatedAt, resolvedAt: mission.resolvedAt ?? null, technicianId: mission.technicianId ?? null, latitude: mission.latitude ?? null, longitude: mission.longitude ?? null, requiredSkills: mission.requiredSkills as TechnicianRequest["requiredSkills"] }) as TechnicianRequest);
}
