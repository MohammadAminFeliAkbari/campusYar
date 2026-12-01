"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { AccelerometerRecord, GPSRecord, PreparedDatasets } from "../../src/lib/datasets/types";
import { applyActivityOverride, classifyActivity, defaultActivityThresholds } from "../../src/lib/sensors/activity";
import { defaultGPSFilterConfig, validateGPSPoint, type GPSValidation } from "../../src/lib/sensors/gps-filter";
import { ReplayEngine, type ReplaySnapshot } from "../../src/lib/sensors/replay-engine";
import { decidePowerPolicy, planAdaptiveBatches } from "../../src/lib/sensors/power-policy";
import { gpsToTelemetry, postTelemetry, postTelemetryBatch, type TelemetryEvent } from "../../src/lib/sensors/transmit";
import { enqueueTelemetry } from "../../src/lib/offline/storage";
import { authApi } from "../../src/lib/api/client";

const server = process.env.NEXT_PUBLIC_SERVER_API_URL ?? "http://localhost:3000/api";
type Timeline = "gps" | "accelerometer";
type EvaluationReport = { evaluatedWindows: number; accuracy: number; limitations: string[] };

export default function TechnicianHome() {
  const [data, setData] = useState<PreparedDatasets | null>(null);
  const [evaluation, setEvaluation] = useState<EvaluationReport | null>(null);
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("در حال بارگذاری داده‌های آماده بازپخش آفلاین…");
  const [timeline, setTimeline] = useState<Timeline>("gps");
  const [selectedRoute, setSelectedRoute] = useState("30");
  const [speed, setSpeed] = useState(4);
  const [snapshot, setSnapshot] = useState<ReplaySnapshot<GPSRecord | AccelerometerRecord>>({ status: "idle", index: 0, progress: 0, speed: 4 });
  const [currentGps, setCurrentGps] = useState<GPSRecord | null>(null);
  const [acceptedGps, setAcceptedGps] = useState<GPSRecord | null>(null);
  const [currentAcceleration, setCurrentAcceleration] = useState<AccelerometerRecord | null>(null);
  const [gpsResults, setGpsResults] = useState<GPSValidation[]>([]);
  const [activityResult, setActivityResult] = useState<ReturnType<typeof classifyActivity> | null>(null);
  const [override, setOverride] = useState<"STATIONARY" | "WALKING" | "UNCERTAIN" | "">("");
  const [urgent, setUrgent] = useState(false);
  const [transmitMode, setTransmitMode] = useState<"FIXED" | "ADAPTIVE">("ADAPTIVE");
  const [networkBusy, setNetworkBusy] = useState(false);
  const [httpCounts, setHttpCounts] = useState({ fixed: 0, adaptive: 0, batches: 0 });
  const [policyChanges, setPolicyChanges] = useState<Array<{ atRecord: number; samplingIntervalMs: number; recordsPerBatch: number; reason: string[] }>>([]);
  const [transmittedCount, setTransmittedCount] = useState(0);
  const engine = useRef<ReplayEngine<GPSRecord | AccelerometerRecord> | null>(null);
  const lastAccepted = useRef<GPSRecord | undefined>(undefined);
  const sensorWindow = useRef<AccelerometerRecord[]>([]);
  const wallStart = useRef(0);

  useEffect(() => { void Promise.all([fetch("/data/prepared-datasets.json").then((response) => response.json()), fetch("/data/evaluation-report.json").then((response) => response.json())]).then(([prepared, report]: [PreparedDatasets, EvaluationReport]) => { setData(prepared); setEvaluation(report); setMessage("داده‌های واقعی و شبیه‌سازی آماده‌اند."); }).catch(() => setMessage("بارگذاری داده‌های محلی ناموفق بود.")); }, []);

  const gpsRecords = useMemo(() => {
    if (!data) return [];
    const records = [...(data.gpsRoutes?.[selectedRoute] ?? data.gps)];
    if (selectedRoute === "30") records.splice(81, 0, data.simulatedGpsJump);
    return records;
  }, [data, selectedRoute]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setMessage("در حال اتصال به سرور مرکزی…");
    try {
      const body = await authApi.login({ email, password });
      if (body.user?.role !== "TECHNICIAN") throw new Error("این حساب، حساب تکنسین نیست.");
      setToken(body.token); setMessage(`خوش آمدید ${body.user.name}. توکن فقط تا پایان این نشست در حافظه نگهداری می‌شود.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "ارتباط با سرور برقرار نشد."); }
  }

  function startReplay() {
    if (!data) return;
    engine.current?.stop(); lastAccepted.current = undefined; sensorWindow.current = []; setGpsResults([]); setAcceptedGps(null); setActivityResult(null);
    const records = timeline === "gps" ? gpsRecords : data.accelerometer;
    wallStart.current = Date.now();
    const firstTimestamp = timeline === "gps" ? Date.parse(gpsRecords[0]!.timestamp) : 0;
    const next = new ReplayEngine<GPSRecord | AccelerometerRecord>(records, {
      timestampMs: (record) => "timestamp" in record ? Date.parse(record.timestamp) : record.timestampMs,
      onRecord: (record) => {
        if ("latitude" in record) {
          const virtualNow = firstTimestamp + (Date.now() - wallStart.current) * speed;
          const validation = validateGPSPoint(record, lastAccepted.current, virtualNow, defaultGPSFilterConfig);
          setCurrentGps(record); setGpsResults((results) => [...results, validation]);
          if (validation.accepted) { lastAccepted.current = record; setAcceptedGps(record); }
        } else {
          setCurrentAcceleration(record); sensorWindow.current = [...sensorWindow.current, record].slice(-defaultActivityThresholds.windowSize);
          setActivityResult(classifyActivity(sensorWindow.current));
        }
      },
      onChange: setSnapshot,
    });
    next.setSpeed(speed); engine.current = next; next.start(); setMessage(timeline === "gps" ? "بازپخش GPS فعال شد. زمان تاریخی ۲۰۱۴ با ساعت مجازی بازپخش سنجیده می‌شود." : "بازپخش شتاب‌سنج بر پایه زمان مشتق‌شده از نرخ ۵۰ هرتز فعال شد؛ این خط زمانی با GPS هم‌زمان فرض نمی‌شود.");
  }

  function pauseReplay() { engine.current?.pause(); }
  function resumeReplay() { engine.current?.resume(); }
  function stopReplay() { engine.current?.stop(); }
  function resetReplay() { engine.current?.reset(); lastAccepted.current = undefined; sensorWindow.current = []; setCurrentGps(null); setAcceptedGps(null); setCurrentAcceleration(null); setActivityResult(null); setGpsResults([]); }

  const latestBattery = currentGps?.simulation?.batteryLevel ?? currentAcceleration?.simulation.batteryLevel ?? 100;
  const latestTemperature = currentGps?.simulation?.temperatureC ?? currentAcceleration?.simulation.temperatureC ?? 25;
  const policy = decidePowerPolicy(Number(latestBattery), Number(latestTemperature), urgent);
  const acceptedCount = gpsResults.filter((item) => item.accepted).length;
  const rejectedCount = gpsResults.length - acceptedCount;
  const reasons = Object.entries(gpsResults.flatMap((item) => item.reasons).reduce<Record<string, number>>((acc, reason) => { acc[reason] = (acc[reason] ?? 0) + 1; return acc; }, {}));
  const automatic = activityResult?.automatic ?? "MISSING_DATA";
  const decision = applyActivityOverride(automatic, override || null);
  const currentGpsEvents = gpsRecords;
  const adaptivePlan = useMemo(() => planAdaptiveBatches(currentGpsEvents, urgent), [currentGpsEvents, urgent]);
  const comparison = { totalRecords: gpsRecords.length, fixedRequests: httpCounts.fixed, adaptiveRequests: httpCounts.adaptive, batches: httpCounts.batches, reductionPercentage: httpCounts.fixed === 0 ? 0 : ((httpCounts.fixed - httpCounts.adaptive) / httpCounts.fixed) * 100 };

  async function transmit() {
    if (!token) { setMessage("برای ارسال داده، ابتدا با حساب تکنسین وارد شوید."); return; }
    setNetworkBusy(true); setTransmittedCount(0); setPolicyChanges(adaptivePlan.policyChanges.map(({ atRecord, policy: chosen }) => ({ atRecord, samplingIntervalMs: chosen.samplingIntervalMs, recordsPerBatch: chosen.recordsPerBatch, reason: chosen.reason })));
    let requestCount = 0; let batchCount = 0;
    const source = transmitMode === "FIXED" ? currentGpsEvents : adaptivePlan.records;
    const validById = new Map<string, GPSValidation>(); let previousValid: GPSRecord | undefined;
    for (const point of currentGpsEvents) {
      const validation = validateGPSPoint(point, previousValid, Date.parse(point.timestamp) + 1_000, defaultGPSFilterConfig);
      validById.set(point.sourceRecordId, validation);
      if (validation.accepted) previousValid = point;
    }
    try {
      const groups = transmitMode === "FIXED" ? source.map((point) => [point]) : adaptivePlan.batches;
      for (const group of groups) {
        const events: TelemetryEvent[] = group.map((point) => {
          const validation = validById.get(point.sourceRecordId)!;
          const battery = point.simulation?.batteryLevel;
          const temperature = point.simulation?.temperatureC;
          return gpsToTelemetry(point, "IDLE", typeof battery === "number" ? battery : null, typeof temperature === "number" ? temperature : null, validation);
        });
        const idempotencyKey = crypto.randomUUID(); const requestId = crypto.randomUUID();
        requestCount++; batchCount++;
        try {
          if (transmitMode === "FIXED") await postTelemetry(server, token, events[0]!, idempotencyKey, requestId);
          else await postTelemetryBatch(server, token, events, idempotencyKey, requestId);
        } catch (error) {
          for (let index = 0; index < events.length; index++) await enqueueTelemetry(events[index], {
            idempotencyKey: transmitMode === "FIXED" ? idempotencyKey : `${idempotencyKey}:${index}`,
            requestId: `${requestId}-${index}`,
          });
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          throw error;
        }
        setTransmittedCount((count) => count + events.length);
      }
      setHttpCounts((counts) => ({ ...counts, [transmitMode === "FIXED" ? "fixed" : "adaptive"]: requestCount, batches: transmitMode === "ADAPTIVE" ? batchCount : counts.batches }));
      setMessage(`${transmitMode === "FIXED" ? "FIXED" : "ADAPTIVE"}: ${source.length} رکورد با ${requestCount} درخواست واقعی HTTP پردازش شد.`);
    } catch (error) {
      setHttpCounts((counts) => ({ ...counts, [transmitMode === "FIXED" ? "fixed" : "adaptive"]: requestCount, batches: transmitMode === "ADAPTIVE" ? batchCount : counts.batches }));
      setMessage(error instanceof Error ? error.message : "ارسال تله‌متری ناموفق بود.");
    }
    finally { setNetworkBusy(false); }
  }

  return <main style={page}>
    <header style={header}><div><small>CampusYar · UCI #341 + #354</small><h1>شبیه‌ساز حسگر تکنسین</h1><p>مسیرهای GPS و شتاب روی خط‌های زمانی مستقل بازپخش می‌شوند. <a href="/dashboard">داشبورد</a> · <a href="/missions">مأموریت‌ها</a> · <a href="/telemetry">تله‌متری</a> · <a href="/offline">صف آفلاین</a></p></div><div style={badge}>{token ? "اتصال تکنسین برقرار است" : "برای ارسال، ورود لازم است"}</div></header>
    {!token && <form onSubmit={login} style={panel}><h2>اتصال به سرور مرکزی</h2><div style={grid2}><label>ایمیل<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} style={field} /></label><label>گذرواژه<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} style={field} /></label></div><button style={button}>ورود</button></form>}
    <section style={panel}><div style={sectionHeading}><h2>انتخاب داده و بازپخش</h2><span>{data?.sources.gps.dataset as string} · {data?.sources.accelerometer.dataset as string}</span></div><div style={grid2}>
      <label>مجموعه GPS<select value="uci354" onChange={() => {}} style={field}><option value="uci354">مسیرهای GPS · مجموعه #354</option></select></label>
      <label>مسیر GPS<select value={selectedRoute} onChange={(e) => setSelectedRoute(e.target.value)} style={field}>{Object.entries(data?.gpsRoutes ?? { "30": data?.gps ?? [] }).map(([id, points]) => <option key={id} value={id}>مسیر {id} · {points.length} نقطه</option>)}</select></label>
      <label>ضبط شتاب‌سنج<select value="exp01_user01" onChange={() => {}} style={field}><option value="exp01_user01">آزمایش ۰۱ · کاربر ۰۱ · نمونه‌های ۲۵۰ تا ۷۴۹</option></select></label>
      <label>محور بازپخش<select value={timeline} onChange={(e) => setTimeline(e.target.value as Timeline)} style={field}><option value="gps">فقط GPS</option><option value="accelerometer">فقط شتاب‌سنج</option></select></label>
    </div><div style={controls}><label>سرعت <input type="range" min="0.25" max="16" step="0.25" value={speed} onChange={(e) => { const value = Number(e.target.value); setSpeed(value); engine.current?.setSpeed(value); }} /> {speed}×</label><button style={button} onClick={startReplay} disabled={!data}>شروع</button><button style={secondary} onClick={pauseReplay}>مکث</button><button style={secondary} onClick={resumeReplay}>ادامه</button><button style={secondary} onClick={stopReplay}>توقف</button><button style={secondary} onClick={resetReplay}>بازنشانی</button></div><div style={progressTrack}><div style={{ ...progressFill, width: `${Math.min(100, snapshot.progress * 100)}%` }} /></div><small>{snapshot.status} · رکورد {snapshot.index} / {timeline === "gps" ? gpsRecords.length : data?.accelerometer.length ?? 0}</small>
    </section>
    <section style={grid2}>
      <article style={panel}><h2>GPS و موقعیت پذیرفته‌شده</h2><p>موقعیت فعلی محلی: {acceptedGps ? `${acceptedGps.latitude.toFixed(6)}, ${acceptedGps.longitude.toFixed(6)}` : "هنوز نقطه پذیرفته‌شده‌ای نیست"}</p><p>پیش‌نمایش رکورد: {currentGps?.sourceRecordId ?? "—"} · {currentGps?.simulated ? "داده شبیه‌سازی‌شده" : "مختصات اصلی"}</p><p>رکوردها: {gpsResults.length} · پذیرفته محلی: {acceptedCount} · ردشده: {rejectedCount}</p><p>مسیر منبع: track {selectedRoute} · دقت: {currentGps?.accuracyM ?? "—"}m ({currentGps?.accuracySource ?? "—"})</p>{reasons.length > 0 && <ul>{reasons.map(([reason, count]) => <li key={reason}>{reason}: {count}</li>)}</ul>}<p style={muted}>نقاط تاریخی با ساعت مجازی بازپخش ارزیابی می‌شوند. نقطه ردشده هرگز موقعیت پذیرفته‌شده را تغییر نمی‌دهد.</p></article>
      <article style={panel}><h2>طبقه‌بندی فعالیت · HAPT</h2><p>رکورد: {currentAcceleration?.sourceRecordId ?? "—"} · زمان: {currentAcceleration ? `${currentAcceleration.timestampMs}ms (مشتق‌شده)` : "—"}</p><p>شتاب: {currentAcceleration ? `x ${currentAcceleration.x.toFixed(4)} · y ${currentAcceleration.y.toFixed(4)} · z ${currentAcceleration.z.toFixed(4)} g` : "—"}</p><p>خودکار: <b>{automatic}</b> · انتخاب‌شده: <b>{decision.selected}</b> · بازنویسی دستی: {decision.userOverride ? "بله" : "خیر"}</p>{activityResult?.features && <p>واریانس اندازه: {activityResult.features.varianceMagnitude.toFixed(6)} · تغییر میانگین: {activityResult.features.meanAbsoluteChange.toFixed(5)}</p>}<label>تنظیم دستی فعالیت<select value={override} onChange={(e) => setOverride(e.target.value as typeof override)} style={field}><option value="">بدون بازنویسی</option><option value="STATIONARY">STATIONARY</option><option value="WALKING">WALKING</option><option value="UNCERTAIN">UNCERTAIN</option></select></label><p>بازه داده ازدست‌رفته شبیه‌سازی‌شده: نمونه‌های 450–454 از بازه اصلی 250–749 (5 نمونه).</p></article>
    </section>
    <section style={panel}><div style={sectionHeading}><h2>سیاست باتری و دما</h2><label><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> مأموریت فوری فعال</label></div><div style={grid4}><Metric label="باتری" value={`${Number(latestBattery).toFixed(1)}%`} /><Metric label="دما" value={`${Number(latestTemperature).toFixed(1)}°C · ${policy.temperatureState}`} /><Metric label="نمونه‌برداری" value={`${policy.samplingIntervalMs}ms`} /><Metric label="اندازه دسته" value={`${policy.recordsPerBatch} رکورد`} /></div><p>{policy.reason.join(" · ")}</p><p style={muted}>در سناریوی کم‌باتری آماده‌شده، نرخ نمونه‌برداری کاهش می‌یابد. مأموریت فوری، نمونه‌برداری مکانی معمول را حفظ می‌کند.</p></section>
    <section style={panel}><div style={sectionHeading}><h2>ارسال و مقایسه شبکه</h2><select value={transmitMode} onChange={(e) => setTransmitMode(e.target.value as "FIXED" | "ADAPTIVE")} style={field}><option value="FIXED">FIXED · هر رکورد یک درخواست</option><option value="ADAPTIVE">ADAPTIVE · ارسال دسته‌ای</option></select></div><p>مجموع رکوردهای GPS: {gpsRecords.length} · رکوردهای ارسال‌شده در اجرای اخیر: {transmittedCount}</p><p>درخواست واقعی FIXED: {httpCounts.fixed} · درخواست واقعی ADAPTIVE: {httpCounts.adaptive} · دسته‌ها: {httpCounts.batches}</p><p>کاهش درخواست اندازه‌گیری‌شده: {comparison.reductionPercentage.toFixed(1)}%</p><button style={button} disabled={networkBusy || !token || !data} onClick={() => void transmit()}>{networkBusy ? "در حال ارسال درخواست‌های HTTP…" : `اجرای واقعی ${transmitMode}`}</button>{policyChanges.length > 0 && <details><summary>تغییرهای سیاست ({policyChanges.length})</summary><ul>{policyChanges.map((item) => <li key={item.atRecord}>رکورد {item.atRecord}: هر {item.samplingIntervalMs}ms · دسته {item.recordsPerBatch} · {item.reason.join(", ")}</li>)}</ul></details>}<p style={muted}>حالت ثابت هر نقطه را جدا می‌فرستد؛ حالت تطبیقی از POST /api/telemetry/batch استفاده می‌کند. نقاط تاریخی در سرور ذخیره می‌شوند، ولی موقعیت زنده تکنسین را به‌روزرسانی نمی‌کنند.</p></section>
    <section style={panel}><div style={sectionHeading}><h2>ارزیابی با برچسب‌های اصلی</h2><a href="/data/evaluation-report.json">گزارش JSON</a></div><p>پنجره‌ها: {evaluation?.evaluatedWindows ?? "—"} · دقت اندازه‌گیری‌شده: {evaluation ? `${(evaluation.accuracy * 100).toFixed(1)}%` : "—"} · recording: exp01_user01.</p><p>گروه‌های اصلی label از فایل labels.txt به WALKING، STATIONARY و UNCERTAIN نگاشت شده‌اند. این دقت مربوط به یک recording است و تعمیم‌پذیری مدل را نشان نمی‌دهد.</p></section>
    <p role="status" aria-live="polite" style={status}>{message}</p>
  </main>;
}

function Metric({ label, value }: { label: string; value: string }) { return <div style={metric}><small>{label}</small><strong>{value}</strong></div>; }

const page: CSSProperties = { maxWidth: 1120, margin: "0 auto", padding: "32px 20px 72px" };
const header: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20, marginBottom: 20 };
const panel: CSSProperties = { background: "white", border: "1px solid #dfe7e9", borderRadius: 16, padding: 20, marginBottom: 16, boxShadow: "0 6px 24px #172f3810" };
const grid2: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 16 };
const grid4: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 12 };
const field: CSSProperties = { display: "block", width: "100%", boxSizing: "border-box", padding: 10, marginTop: 6, border: "1px solid #cdd9dc", borderRadius: 9, background: "white" };
const button: CSSProperties = { padding: "10px 16px", border: 0, borderRadius: 9, color: "white", background: "#176b59", cursor: "pointer" };
const secondary: CSSProperties = { ...button, background: "#e8f0ef", color: "#20574d" };
const controls: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, margin: "18px 0 12px" };
const progressTrack: CSSProperties = { height: 8, background: "#e7eeee", borderRadius: 8, overflow: "hidden", marginBottom: 8 };
const progressFill: CSSProperties = { height: "100%", background: "#2e8b72", transition: "width .15s linear" };
const sectionHeading: CSSProperties = { display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 };
const badge: CSSProperties = { background: "#e8f2ef", color: "#176b59", padding: "8px 12px", borderRadius: 999, whiteSpace: "nowrap" };
const metric: CSSProperties = { display: "grid", gap: 8, background: "#f3f8f6", borderRadius: 12, padding: 14 };
const muted: CSSProperties = { color: "#697980", fontSize: 13, lineHeight: 1.7 };
const status: CSSProperties = { position: "sticky", bottom: 8, background: "#153b34", color: "white", padding: 12, borderRadius: 12, lineHeight: 1.6 };
