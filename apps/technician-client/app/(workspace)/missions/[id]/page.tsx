"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ArrowRight, Clock3, MapPin, Save, Send } from "lucide-react";
import { requestApi, type RequestStatus } from "../../../../src/lib/api/client";
import { getAll, getLocalCounts, getOne, queueRepairReport, saveRepairDraft, updateMissionStatusLocally } from "../../../../src/lib/offline/storage";
import { cacheMission, getCachedMission } from "../../../../src/lib/offline/repositories/mission.repository";
import type { PendingOperation, RepairDraft, SyncConflict } from "../../../../src/lib/offline/types";
import { synchronize } from "../../../../src/lib/offline/sync";
import { ErrorState, LoadingState } from "../../../../src/components/feedback";

const reportSchema = z.object({ summary: z.string().trim().min(5, "خلاصه باید حداقل ۵ نویسه باشد.").max(5000, "خلاصه بیش از حد طولانی است."), parts: z.string().max(8000), laborMinutes: z.string().optional().transform((value) => value === "" || value === undefined ? undefined : Number(value)).pipe(z.number().int().min(0).max(100000).optional()) });
type ReportFields = z.input<typeof reportSchema>;
type ReportOutput = z.output<typeof reportSchema>;
const apiBase = process.env.NEXT_PUBLIC_SERVER_API_URL?.replace(/\/api\/?$/, "") ?? "http://localhost:3000";
const statusNames: Record<string, string> = { ASSIGNED: "ارجاع‌شده", IN_PROGRESS: "در حال انجام", RESOLVED: "حل‌شده", CANCELED: "لغوشده", OPEN: "باز" };

export default function MissionDetailsPage() {
  const params = useParams<{ id: string }>(); const id = params.id; const client = useQueryClient(); const [message, setMessage] = useState(""); const [draftState, setDraftState] = useState<RepairDraft | null>(null); const [localConflict, setLocalConflict] = useState<SyncConflict | null>(null); const [counts, setCounts] = useState({ PENDING: 0, SYNCING: 0, SYNCED: 0, FAILED: 0, CONFLICT: 0 });
  const mission = useQuery({ queryKey: ["mission", id], queryFn: async () => { try { const value = await requestApi.get(id); return (await cacheMission(value)) ?? value; } catch (error) { const cached = await getCachedMission(id); if (!cached) throw error; return cached; } } }); const reports = useQuery({ queryKey: ["mission-reports", id], queryFn: () => requestApi.reports(id) });
  const form = useForm<ReportFields, unknown, ReportOutput>({ resolver: zodResolver(reportSchema), defaultValues: { summary: "", parts: "", laborMinutes: "" } }); const { reset } = form;
  const loadLocal = useCallback(async () => { const [draft, allConflicts, operations, localCounts] = await Promise.all([getOne<RepairDraft>("drafts", `mission-report:${id}`), getAll<SyncConflict>("conflicts"), getAll<{ operationId: string; url: string }>("operations"), getLocalCounts()]); setDraftState(draft ?? null); setCounts(localCounts); const missionOperationIds = new Set(operations.filter((operation) => operation.url.includes(encodeURIComponent(id))).map((operation) => operation.operationId)); setLocalConflict(allConflicts.find((item) => !item.resolvedAt && missionOperationIds.has(item.operationId)) ?? null); if (draft) reset({ summary: draft.summary, parts: draft.partsUsed.join(", "), laborMinutes: draft.laborMinutes == null ? "" : String(draft.laborMinutes) }); }, [id, reset]);
  useEffect(() => { const timer = window.setTimeout(() => void loadLocal(), 0); return () => window.clearTimeout(timer); }, [loadLocal]);
  const runSync = async (operationId: string) => {
    const result = await synchronize({ apiBase, getToken: () => undefined });
    const operation = await getOne<PendingOperation & { id: string }>("operations", operationId);
    await loadLocal();
    if (operation?.state === "SYNCED") { setMessage("سرور دریافت و ثبت عملیات را تأیید کرد."); await Promise.all([client.invalidateQueries({ queryKey: ["mission", id] }), client.invalidateQueries({ queryKey: ["mission-reports", id] }), client.invalidateQueries({ queryKey: ["missions"] })]); }
    else if (operation?.state === "CONFLICT" || result.conflicts) { setMessage("تعارض نسخه رخ داده است؛ داده محلی و آخرین نسخه سرور برای بازبینی نگهداری شده‌اند."); }
    else if (operation?.state === "FAILED" || result.failed) { setMessage("ارسال با خطای دائمی روبه‌رو شد. جزئیات را در صف آفلاین بررسی کنید."); }
    else setMessage("عملیات در حافظه پایدار دستگاه نگهداری شده و منتظر همگام‌سازی است.");
    return { result, operationId };
  };

  const saveDraft = useMutation({ mutationFn: async (parsed: ReportOutput) => {
    const saved = await saveRepairDraft({ id: `mission-report:${id}`, maintenanceRequestId: id, summary: parsed.summary, partsUsed: parsed.parts.split(",").map((part) => part.trim()).filter(Boolean), laborMinutes: parsed.laborMinutes }); return saved;
  }, onSuccess: async (draft) => { setDraftState(draft); await loadLocal(); setMessage("پیش‌نویس به‌صورت محلی ذخیره شد؛ هنوز به سرور ارسال نشده است."); } });

  const submitReport = useMutation({ mutationFn: async (parsed: ReportOutput) => {
    const partsUsed = parsed.parts.split(",").map((part) => part.trim()).filter(Boolean);
    const draft = await saveRepairDraft({ id: `mission-report:${id}`, maintenanceRequestId: id, summary: parsed.summary, partsUsed, laborMinutes: parsed.laborMinutes });
    const operation = await queueRepairReport(draft);
    return runSync(operation.operationId);
  } });

  const statusChange = useMutation({ mutationFn: async (nextStatus: RequestStatus) => {
    const item = mission.data!;
    const operation = await updateMissionStatusLocally(id, nextStatus);
    client.setQueryData(["mission", id], { ...item, status: nextStatus });
    client.setQueryData<{ items: Array<{ id: string; status: RequestStatus }> }>(["missions"], (current) => current ? { ...current, items: current.items.map((row) => row.id === id ? { ...row, status: nextStatus } : row) } : current);
    setMessage("وضعیت روی این دستگاه ذخیره شد؛ تأیید سرور هنوز دریافت نشده است.");
    return runSync(operation.operationId);
  } });

  if (mission.isPending) return <LoadingState />; if (mission.isError) return <ErrorState message={mission.error.message} retry={() => void mission.refetch()} />;
  const item = mission.data; const canStart = item.status === "ASSIGNED"; const canResolve = item.status === "IN_PROGRESS";
  return <div className="tech-page"><div className="tech-page-heading"><div><Link href="/missions" className="tech-back-link"><ArrowRight size={16} />بازگشت به مأموریت‌ها</Link><span className="tech-eyebrow">مأموریت · نسخه {item.version}</span><h1>{item.title}</h1><p>{item.building}{item.room ? ` · اتاق ${item.room}` : ""}</p></div><span className={`mission-status ${item.status.toLowerCase()}`}>{statusNames[item.status]}</span></div>
    {message && <div className="tech-notice" role="status">{message}</div>}{submitReport.error && <div className="tech-error" role="alert">{submitReport.error.message}</div>}{statusChange.error && <div className="tech-error" role="alert">{statusChange.error.message}</div>}
    {localConflict && <section className="tech-conflict"><b>تعارض همگام‌سازی</b><p>{localConflict.reason}</p><div className="tech-version-grid"><div><strong>نسخه محلی</strong><pre>{JSON.stringify(localConflict.localData ?? localConflict.localVersion, null, 2)}</pre></div><div><strong>آخرین نسخه سرور</strong><pre>{JSON.stringify(localConflict.serverData ?? (typeof localConflict.serverVersion === "object" ? localConflict.serverVersion : null), null, 2)}</pre></div></div><p>برای مقایسه و تصمیم‌گیری به <Link href="/offline">مدیریت تعارض‌ها</Link> بروید.</p></section>}
    {item.localSyncState && <div className={`local-state ${item.localSyncState === "FAILED" ? "failed" : item.localSyncState === "CONFLICT" ? "conflict" : ""}`} role="status">{item.localSyncState === "PENDING" || item.localSyncState === "SYNCING" ? "تغییر وضعیت در انتظار همگام‌سازی است." : item.localSyncState === "FAILED" ? <span>تغییر وضعیت ناموفق است؛ داده محلی حفظ شده. <Link href="/offline">مشاهده صف و تلاش دوباره</Link></span> : <span>تعارض؛ هر دو نسخه حفظ شده‌اند. <Link href="/offline">بازبینی تعارض</Link></span>}</div>}
    <section className="tech-two-col"><article className="tech-panel"><div className="tech-panel-head"><div><h2>شرح مأموریت</h2><p>ثبت‌کننده: {item.reporter?.name ?? "—"}</p></div></div><p className="mission-description">{item.description}</p><div className="mission-facts"><div><small>اولویت</small><b>{item.priority}</b></div><div><small>ثبت</small><b><Clock3 size={14} />{new Date(item.createdAt).toLocaleString("fa-IR")}</b></div><div><small>مکان</small><b><MapPin size={14} />{item.latitude == null || item.longitude == null ? "ثبت نشده" : `${Number(item.latitude).toFixed(5)}, ${Number(item.longitude).toFixed(5)}`}</b></div><div><small>مهارت</small><b>{item.requiredSkills?.map((skill) => skill.skill.name).join("، ") || "عمومی"}</b></div></div></article>
      <article className="tech-panel"><div className="tech-panel-head"><div><h2>اقدامات مأموریت</h2><p>وضعیت {statusChange.isPending ? "به‌صورت محلی ذخیره شده و در صف همگام‌سازی است." : "با نسخه پایه به سرور ارسال می‌شود."}</p></div></div>{canStart && <button className="tech-button primary full-width" disabled={statusChange.isPending} onClick={() => statusChange.mutate("IN_PROGRESS")}>شروع مأموریت · نسخه {item.version}</button>}{canResolve && <button className="tech-button primary full-width" disabled={statusChange.isPending} onClick={() => statusChange.mutate("RESOLVED")}>اتمام مأموریت · نسخه {item.version}</button>}{!canStart && !canResolve && <p>در این وضعیت امکان تغییر مأموریت وجود ندارد.</p>}<Link className="tech-button secondary full-width" href="/offline">عملیات صف‌شده: {counts.PENDING + counts.SYNCING + counts.FAILED + counts.CONFLICT}</Link></article></section>
    <section className="tech-panel"><div className="tech-panel-head"><div><h2>گزارش تعمیر</h2><p>پیش‌نویس در IndexedDB ذخیره می‌شود؛ ارسال پس از تأیید دستی شما انجام خواهد شد.</p></div><span className={`local-state ${draftState?.sync.state === "SYNCED" ? "synced" : ""}`}>{draftState?.sync.state ?? "بدون پیش‌نویس"}</span></div><form className="tech-report-form" onSubmit={form.handleSubmit((value) => submitReport.mutate(value))} noValidate><label>خلاصه تعمیر<textarea rows={4} {...form.register("summary")} placeholder="اقدام انجام‌شده و نتیجه بررسی" />{form.formState.errors.summary && <small className="tech-field-error">{form.formState.errors.summary.message}</small>}</label><label>قطعات استفاده‌شده<input {...form.register("parts")} placeholder="برای جداسازی، از کاما استفاده کنید" /></label><label>زمان کار (دقیقه)<input type="number" min="0" {...form.register("laborMinutes")} /></label><div className="tech-heading-actions"><button type="button" className="tech-button secondary" disabled={saveDraft.isPending} onClick={form.handleSubmit((value) => saveDraft.mutate(value))}><Save size={16} />ذخیره پیش‌نویس</button><button type="submit" className="tech-button primary" disabled={submitReport.isPending}><Send size={16} />{submitReport.isPending ? "در حال صف‌گذاری و همگام‌سازی…" : "ثبت و ارسال گزارش"}</button></div></form></section>
    <section className="tech-panel"><div className="tech-panel-head"><div><h2>گزارش‌های ثبت‌شده در سرور</h2><p>عملیات محلی فقط پس از پاسخ سرور در این فهرست ظاهر می‌شوند.</p></div><button className="tech-button secondary" onClick={() => void reports.refetch()}>تازه‌سازی</button></div>{reports.isPending ? <LoadingState /> : reports.isError ? <ErrorState message={reports.error.message} retry={() => void reports.refetch()} /> : reports.data.length ? <div className="tech-list">{reports.data.map((report) => <article key={report.id}><div><b>{report.summary}</b><small>{report.partsUsed.join("، ") || "بدون قطعه"} · {report.laborMinutes ?? "—"} دقیقه</small></div><span>{new Date(report.createdAt).toLocaleString("fa-IR")}</span></article>)}</div> : <div className="tech-empty">هنوز گزارشی در سرور ثبت نشده است.</div>}</section>
    <div className="tech-count-grid small-counts">{Object.entries(counts).map(([name, count]) => <div key={name}><b>{count.toLocaleString("fa-IR")}</b><span>{name}</span></div>)}</div>
  </div>;
}
