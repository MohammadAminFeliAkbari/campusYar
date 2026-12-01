"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { deleteOne, enqueueOperation, getAll, getLocalCounts, retryFailedOperation, saveRepairDraft } from "../lib/offline/storage";
import { getNetworkSimulation, getNetworkState, resolveConflict, setNetworkSimulation, subscribeNetworkState, synchronize } from "../lib/offline/sync";
import type { LocalCounts, NetworkState, PendingOperation, RepairDraft, SyncConflict } from "../lib/offline/types";
import { authApi } from "../lib/api/client";

const apiBase = process.env.NEXT_PUBLIC_SERVER_API_URL ?? "http://localhost:3000/api";
const emptyCounts: LocalCounts = { PENDING: 0, SYNCING: 0, SYNCED: 0, FAILED: 0, CONFLICT: 0 };

export default function OfflineDashboard() {
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("عملیات و پیش‌نویس‌ها روی همین دستگاه نگهداری می‌شوند.");
  const [network, setNetwork] = useState<NetworkState>(getNetworkState());
  const [simulation, setSimulation] = useState("NONE");
  const [counts, setCounts] = useState(emptyCounts);
  const [drafts, setDrafts] = useState<RepairDraft[]>([]);
  const [operations, setOperations] = useState<Array<PendingOperation & { id: string }>>([]);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [telemetry, setTelemetry] = useState<Array<Record<string, unknown>>>([]);
  const [requestId, setRequestId] = useState("");
  const [draftId, setDraftId] = useState("");
  const [requestIdForReport, setRequestIdForReport] = useState("");
  const [summary, setSummary] = useState("");
  const [parts, setParts] = useState("");
  const [laborMinutes, setLaborMinutes] = useState("");

  const refresh = useCallback(async () => {
    try {
      const [nextCounts, nextDrafts, nextOperations, nextConflicts, nextTelemetry, nextSimulation] = await Promise.all([
        getLocalCounts(), getAll<RepairDraft>("drafts"), getAll<PendingOperation & { id: string }>("operations"),
        getAll<SyncConflict>("conflicts"), getAll<Record<string, unknown>>("telemetry"), getNetworkSimulation(),
      ]);
      setCounts(nextCounts);
      setDrafts(nextDrafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      setOperations(nextOperations.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
      setConflicts(nextConflicts);
      setTelemetry(nextTelemetry.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
      setSimulation(nextSimulation.mode);
    } catch (error) { setMessage(error instanceof Error ? error.message : "ذخیره‌سازی محلی در دسترس نیست."); }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(refresh);
    const unsubscribe = subscribeNetworkState(setNetwork);
    const onOnline = () => { setNetwork("RECONNECTING"); void synchronize({ apiBase, getToken: () => token || undefined }).finally(refresh); };
    const onOffline = () => setNetwork("OFFLINE");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => { unsubscribe(); window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
  }, [refresh, token]);

  async function login(event: FormEvent) {
    event.preventDefault();
    try {
      const body = await authApi.login({ email, password });
      if (body.user?.role !== "TECHNICIAN") throw new Error("این حساب، حساب تکنسین نیست.");
      setToken(body.token); setMessage("ورود انجام شد؛ توکن فقط در حافظه همین صفحه است.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "ارتباط با سرور برقرار نشد."); }
  }

  async function saveDraft(event: FormEvent) {
    event.preventDefault();
    try {
      const id = draftId || crypto.randomUUID();
      await saveRepairDraft({ id, maintenanceRequestId: requestIdForReport, summary, partsUsed: parts.split(",").map((part) => part.trim()).filter(Boolean), laborMinutes: laborMinutes ? Number(laborMinutes) : undefined });
      setDraftId(id); setMessage("پیش‌نویس گزارش روی دستگاه ذخیره شد."); await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "ذخیره پیش‌نویس ناموفق بود."); }
  }

  function resumeDraft(draft: RepairDraft) {
    setDraftId(draft.id); setRequestIdForReport(draft.maintenanceRequestId); setSummary(draft.summary); setParts(draft.partsUsed.join(", ")); setLaborMinutes(draft.laborMinutes === undefined ? "" : String(draft.laborMinutes));
  }

  async function queueReport(draft: RepairDraft) {
    if (!token) { setMessage("برای ارسال یا همگام‌سازی، با حساب تکنسین وارد شوید."); return; }
    const operationId = crypto.randomUUID();
    await enqueueOperation({ operationId, draftId: draft.id, type: "CREATE_REPAIR_REPORT", url: `/api/requests/${encodeURIComponent(draft.maintenanceRequestId)}/reports`, method: "POST", payload: { summary: draft.summary, partsUsed: draft.partsUsed, laborMinutes: draft.laborMinutes }, idempotencyKey: `report:${operationId}`, requestId: crypto.randomUUID() });
    await refresh(); setMessage("گزارش تعمیر به صف افزوده و به‌صورت پایدار ذخیره شد.");
  }

  async function queueStatus(operation: PendingOperation & { id: string }) {
    if (!token) { setMessage("برای همگام‌سازی عملیات وارد شوید."); return; }
    await enqueueOperation({ type: "UPDATE_REQUEST_STATUS", url: operation.url, method: "PATCH", payload: operation.payload, baseVersion: operation.baseVersion, idempotencyKey: crypto.randomUUID(), requestId: crypto.randomUUID() });
    await refresh();
  }

  async function syncNow() {
    const result = await synchronize({ apiBase, getToken: () => token || undefined });
    setMessage(`همگام‌سازی انجام شد: ${result.synced} مورد در سرور تأیید شد، ${result.retrying} مورد برای تلاش بعدی ماند و ${result.conflicts} تعارض ثبت شد.`);
    await refresh();
  }

  async function selectSimulation(mode: string) {
    const permitted = process.env.NODE_ENV !== "production" ? mode : "NONE";
    await setNetworkSimulation({ mode: permitted as "NONE" | "DISCONNECT" | "TIMEOUT" | "SERVER_ERROR" | "LOST_RESPONSE_AFTER_COMMIT" });
    await refresh();
  }

  return <main dir="rtl" style={{ maxWidth: 1050, margin: "0 auto", padding: 24, color: "#18332e" }}>
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}><div><h1>کار در حالت آفلاین</h1><p>پیش‌نویس‌ها و عملیات در IndexedDB نگهداری و پس از اتصال با سرور همگام می‌شوند.</p></div><strong style={{ background: "#e7f2ef", padding: 10, borderRadius: 9 }}>وضعیت شبکه: {network}</strong></header>
    {!token && <form onSubmit={login} style={panel}><h2>ورود تکنسین</h2><div style={row}><input aria-label="ایمیل" type="email" required placeholder="ایمیل" value={email} onChange={(e) => setEmail(e.target.value)} style={field} /><input aria-label="رمز عبور" type="password" required placeholder="رمز عبور" value={password} onChange={(e) => setPassword(e.target.value)} style={field} /><button>ورود</button></div></form>}
    <section style={panel}><div style={row}><h2>عملیات محلی</h2><button onClick={() => void syncNow()} disabled={!token}>همگام‌سازی دستی</button><button onClick={() => void refresh()}>بازخوانی محلی</button></div><div style={row}>{Object.entries(counts).map(([state, count]) => <div key={state} style={counter}><strong>{count}</strong><span>{state}</span></div>)}</div></section>
    <section style={panel}><h2>پیش‌نویس گزارش تعمیر</h2><form onSubmit={saveDraft} style={{ display: "grid", gap: 10 }}><input aria-label="شناسه درخواست" required placeholder="شناسه درخواست نگهداری" value={requestIdForReport} onChange={(e) => setRequestIdForReport(e.target.value)} style={field} /><textarea aria-label="خلاصه" required placeholder="خلاصه تعمیر" value={summary} onChange={(e) => setSummary(e.target.value)} style={field} /><input aria-label="قطعات" placeholder="قطعات استفاده‌شده، جداشده با کاما" value={parts} onChange={(e) => setParts(e.target.value)} style={field} /><input aria-label="دقایق کار" type="number" min="0" placeholder="دقایق کار" value={laborMinutes} onChange={(e) => setLaborMinutes(e.target.value)} style={field} /><button type="submit">{draftId ? "ذخیره تغییرات پیش‌نویس" : "ساخت پیش‌نویس"}</button></form><ul>{drafts.map((draft) => <li key={draft.id} style={{ margin: "12px 0" }}><strong>{draft.summary}</strong> · درخواست {draft.maintenanceRequestId} · {draft.sync.state}<div style={row}><button onClick={() => resumeDraft(draft)}>ادامه / ویرایش</button><button disabled={!token} onClick={() => void queueReport(draft)}>افزودن گزارش به صف</button><button onClick={() => void deleteOne("drafts", draft.id).then(refresh)}>حذف پیش‌نویس</button></div></li>)}</ul></section>
    <section style={panel}><h2>صف و جزئیات عملیات</h2><ul>{operations.map((operation) => <li key={operation.operationId} style={{ margin: "12px 0" }}><strong>{operation.type}</strong> · {operation.state} · تلاش {operation.retryCount}<details><summary>جزئیات</summary><pre dir="ltr" style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify({ id: operation.operationId, createdAt: operation.createdAt, baseVersion: operation.baseVersion, idempotencyKey: operation.idempotencyKey, requestId: operation.requestId, payload: operation.payload, lastError: operation.lastError }, null, 2)}</pre></details>{operation.state === "FAILED" && <button onClick={() => void retryFailedOperation(operation.operationId).then(refresh)}>تلاش دوباره</button>}{operation.state === "CONFLICT" && <button onClick={() => void queueStatus(operation)}>ساخت عملیات جدید برای تصمیم کاربر</button>}</li>)}</ul><h3>صف تله‌متری: {telemetry.length}</h3></section>
    <section style={panel}><h2>تعارض‌ها</h2>{conflicts.length === 0 ? <p>تعارضی ثبت نشده است.</p> : conflicts.map((conflict) => <article key={conflict.id} style={{ borderTop: "1px solid #dfe7e9", paddingTop: 12 }}><p>{conflict.reason} · نسخه سرور {conflict.serverVersionNumber ?? "نامشخص"}</p><div style={row}><div><strong>داده محلی</strong><pre style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(conflict.localVersion, null, 2)}</pre></div><div><strong>آخرین داده سرور</strong><pre style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(conflict.serverVersion, null, 2)}</pre></div></div><button onClick={() => void resolveConflict(conflict.operationId, "USE_SERVER").then(refresh)}>نگه‌داشتن نسخه سرور</button><button onClick={() => void resolveConflict(conflict.operationId, "RETRY_LOCAL").then(refresh)}>بازبینی و ارسال مجدد داده محلی</button></article>)}</section>
    {process.env.NODE_ENV !== "production" && <section style={panel}><h2>کنترل شبکه توسعه</h2><select aria-label="شبیه‌سازی شبکه" value={simulation} onChange={(e) => void selectSimulation(e.target.value)} style={field}>{["NONE", "DISCONNECT", "TIMEOUT", "SERVER_ERROR", "LOST_RESPONSE_AFTER_COMMIT"].map((mode) => <option key={mode}>{mode}</option>)}</select></section>}
    <form onSubmit={(event) => { event.preventDefault(); void enqueueOperation({ type: "UPDATE_REQUEST_STATUS", url: `/api/requests/${encodeURIComponent(requestId)}/status`, method: "PATCH", payload: { status: "IN_PROGRESS", baseVersion: 1 }, baseVersion: 1, idempotencyKey: crypto.randomUUID(), requestId: crypto.randomUUID() }).then(refresh); }} style={panel}><h2>نمونه عملیات وضعیت نسخه‌دار</h2><div style={row}><input aria-label="شناسه درخواست وضعیت" required placeholder="شناسه درخواست" value={requestId} onChange={(e) => setRequestId(e.target.value)} style={field} /><button>افزودن شروع کار نسخه ۱ به صف</button></div></form>
    <p role="status" aria-live="polite">{message}</p>
  </main>;
}

const panel = { background: "white", border: "1px solid #dce7e4", borderRadius: 14, padding: 18, margin: "16px 0", boxShadow: "0 5px 20px #18332e0c" };
const row = { display: "flex", alignItems: "center", flexWrap: "wrap" as const, gap: 10 };
const field = { padding: 10, borderRadius: 8, border: "1px solid #bdceca", minWidth: 180 };
const counter = { display: "grid", gap: 4, padding: 12, borderRadius: 10, background: "#f1f7f5", minWidth: 80 };
