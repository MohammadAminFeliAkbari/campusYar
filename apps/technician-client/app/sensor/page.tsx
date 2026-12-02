"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { AccelerometerRecord, GPSRecord, PreparedDatasets } from "../../src/lib/datasets/types";
import { applyActivityOverride, classifyActivity, defaultActivityThresholds } from "../../src/lib/sensors/activity";
import { defaultGPSFilterConfig, timestampToReplayMs, validateGPSPoint, type GPSValidation } from "../../src/lib/sensors/gps-filter";
import { ReplayEngine, type ReplaySnapshot } from "../../src/lib/sensors/replay-engine";
import { decidePowerPolicy, planAdaptiveBatches } from "../../src/lib/sensors/power-policy";
import { gpsToTelemetry, type TelemetryEvent } from "../../src/lib/sensors/transmit";
import { enqueueTelemetryBatch, flushDatasetTelemetry, getAll, persistDatasetTelemetry } from "../../src/lib/offline/storage";
import { synchronize } from "../../src/lib/offline/sync";
import { authApi, getAccessToken } from "../../src/lib/api/client";
import { getOfflineDatabase } from "../../src/lib/offline/database/offline-db";
import { cacheTechnicianProfile } from "../../src/lib/offline/session";
import type { NetworkState } from "../../src/lib/offline/types";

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
  const [gpsOffset, setGpsOffset] = useState(0);
  const [selectedHapt, setSelectedHapt] = useState("hapt-acc-exp01-user01");
  const [sampleOffset, setSampleOffset] = useState(249);
  const [availableDatasets, setAvailableDatasets] = useState<Array<{ id: string; kind: "gps" | "accelerometer"; title: string; samples?: number; samplingHz?: number; units?: string; timestampBasis: string; labelsAvailable?: boolean; availableFields?: string[]; labels?: string[]; source?: string }>>([]);
  const [telemetryCounts, setTelemetryCounts] = useState({ PENDING: 0, SYNCED: 0, FAILED: 0 });
  const [networkState, setNetworkState] = useState<NetworkState>("RECONNECTING");
  const [playbackPosition, setPlaybackPosition] = useState(0);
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
  const sessionCreatedAt = useRef(new Date().toISOString());
  const lastSessionWrite = useRef(0);
  const latestGpsRef = useRef<GPSRecord | null>(null);
  const lastTelemetryWindow = useRef(0);
  const continueChunkStart = useRef(false);
  const continueTarget = useRef<{ gpsOffset: number; sampleOffset: number } | null>(null);

  useEffect(() => { void (async () => {
    try {
      const listing = await fetch("/api/datasets", { cache: "no-store" });
      if (!listing.ok) throw new Error("مجموعه داده روی سرور تکنسین پیکربندی نشده است.");
      const { datasets } = await listing.json() as { datasets: typeof availableDatasets };
      const gps = datasets.filter((dataset) => dataset.kind === "gps"); const acc = datasets.filter((dataset) => dataset.kind === "accelerometer");
      if (!gps.length || !acc.length) throw new Error("ضبط GPS یا HAPT در مجموعه داده پیدا نشد.");
      const saved = await getOfflineDatabase().replay.get("active");
      const savedGpsOffset = await getOfflineDatabase().metadata.get("dataset-gps-chunk-offset") as { value?: number } | undefined;
      sessionCreatedAt.current = saved?.createdAt ?? sessionCreatedAt.current;
      setAvailableDatasets(datasets);
      setSelectedRoute(saved?.gpsDatasetId?.replace("gps-track-", "") ?? gps[0]!.id.replace("gps-track-", ""));
      setGpsOffset(savedGpsOffset?.value ?? 0);
      setSelectedHapt(saved?.accelerometerDatasetId ?? acc[0]!.id);
      setSampleOffset(saved?.selectedStartTime ?? 249);
      setSpeed(saved?.playbackSpeed ?? 4); setPlaybackPosition(saved?.playbackPosition ?? 0);
      setMessage("فهرست مجموعه‌ها از سرور بارگیری شد؛ داده‌ها در بخش‌های محدود خوانده می‌شوند.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "بارگذاری مجموعه داده ناموفق بود."); }
  })(); }, []);

  useEffect(() => {
    if (!availableDatasets.length || !selectedHapt) return;
    let cancelled = false;
    void (async () => {
      try {
        setMessage("در حال خواندن بخش داده انتخاب‌شده…"); setData(null);
        const gpsId = `gps-track-${selectedRoute}`;
        const fetchChunk = async (id: string, offset: number, limit: number) => {
          const response = await fetch(`/api/datasets/${encodeURIComponent(id)}/data?offset=${offset}&limit=${limit}`, { cache: "no-store" });
          const body = await response.json() as { rows?: Array<Record<string, unknown>>; error?: string };
          if (!response.ok || !body.rows) throw new Error(body.error ?? "خواندن بخش داده ناموفق بود.");
          return body.rows;
        };
        const [gpsRows, accRows] = await Promise.all([fetchChunk(gpsId, gpsOffset, 500), fetchChunk(selectedHapt, sampleOffset, 500)]);
        if (cancelled) return;
        const gps = gpsRows.map((row) => ({ timestamp: String(row.timestamp), latitude: Number(row.latitude), longitude: Number(row.longitude), sourceRecordId: String(row.id), trackId: String(row.trackId), simulated: false }));
        const accelerometer = accRows.map((row) => ({ timestampMs: Number(row.timestampMs), timeBasis: "derived_replay_relative_from_50Hz_sampling_rate" as const, x: Number(row.x), y: Number(row.y), z: Number(row.z), labelId: typeof row.labelId === "number" ? row.labelId : undefined, label: typeof row.label === "string" ? row.label : undefined, activityCategory: typeof row.labelId === "number" ? ([1, 2, 3].includes(row.labelId) ? "WALKING" : [4, 5, 6].includes(row.labelId) ? "STATIONARY" : "UNCERTAIN") as "WALKING" | "STATIONARY" | "UNCERTAIN" : undefined, sourceRecordId: `${selectedHapt}:${row.sample}`, sourceSampleNumber: Number(row.sample), simulated: false, simulatedSensorMissing: false }));
        const gpsInfo = availableDatasets.find((dataset) => dataset.id === gpsId); const accInfo = availableDatasets.find((dataset) => dataset.id === selectedHapt);
        setData({ schemaVersion: 1, sources: { gps: { dataset: gpsInfo?.title ?? gpsId, timestamp: gpsInfo?.timestampBasis ?? "source string; timezone unspecified", accuracyM: "not present" }, accelerometer: { dataset: accInfo?.title ?? selectedHapt, samplingHz: accInfo?.samplingHz ?? 50, units: accInfo?.units ?? "g", timestamp: accInfo?.timestampBasis ?? "relative sample offset" } }, selections: { gpsId, gpsOffset, selectedHapt, haptOffset: sampleOffset }, accelerometer, gps, gpsRoutes: { [selectedRoute]: gps } });
        const reportResponse = await fetch("/data/evaluation-report.json", { cache: "no-store" });
        if (reportResponse.ok && selectedHapt === "hapt-acc-exp01-user01") setEvaluation(await reportResponse.json() as EvaluationReport);
        setMessage(`داده‌ها در بخش‌های حداکثر ۵۰۰ نمونه‌ای بارگیری شدند. ${gpsInfo?.timestampBasis ?? "زمان GPS ثبت نشده"} دقت GPS، باتری و دما در منبع موجود نیست.`);
      } catch (error) { if (!cancelled) setMessage(error instanceof Error ? error.message : "بارگذاری بخش داده ناموفق بود."); }
    })();
    return () => { cancelled = true; engine.current?.stop(); };
  }, [availableDatasets, selectedRoute, selectedHapt, sampleOffset, gpsOffset]);

  useEffect(() => {
    const target = continueTarget.current;
    if (!data || !target || Number(data.selections.gpsOffset) !== target.gpsOffset || Number(data.selections.haptOffset) !== target.sampleOffset) return;
    continueTarget.current = null;
    startReplay();
  }, [data]);

  useEffect(() => {
    if (!availableDatasets.length) return;
    const now = Date.now(); if (snapshot.status === "playing" && now - lastSessionWrite.current < 1_000) return;
    lastSessionWrite.current = now;
    void getOfflineDatabase().replay.put({ id: "active", gpsDatasetId: `gps-track-${selectedRoute}`, accelerometerDatasetId: selectedHapt, playbackPosition, playbackSpeed: speed, selectedStartTime: sampleOffset, selectedEndTime: sampleOffset + 499, isPaused: snapshot.status !== "playing", createdAt: sessionCreatedAt.current, updatedAt: new Date().toISOString() });
    void getOfflineDatabase().metadata.put({ id: "dataset-gps-chunk-offset", value: gpsOffset });
  }, [availableDatasets.length, selectedRoute, selectedHapt, sampleOffset, gpsOffset, snapshot.index, snapshot.status, speed, playbackPosition]);

  useEffect(() => {
    const apiBase = server.replace(/\/api\/?$/, "");
    const sync = () => { void synchronize({ apiBase, getToken: () => token || getAccessToken(), onState: setNetworkState }); };
    sync(); window.addEventListener("online", sync); window.addEventListener("focus", sync);
    return () => { window.removeEventListener("online", sync); window.removeEventListener("focus", sync); };
  }, [token]);

  useEffect(() => {
    const refresh = async () => {
      const rows = await getAll<{ status?: string; state?: string }>("telemetry");
      setTelemetryCounts({
        PENDING: rows.filter((row) => ["PENDING", "SYNCING"].includes(row.status ?? row.state ?? "")).length,
        SYNCED: rows.filter((row) => (row.status ?? row.state) === "SYNCED").length,
        FAILED: rows.filter((row) => ["FAILED", "CONFLICT"].includes(row.status ?? row.state ?? "")).length,
      });
    };
    void refresh(); window.addEventListener("campusyar:offline-change", refresh);
    return () => window.removeEventListener("campusyar:offline-change", refresh);
  }, []);

  const gpsRecords = useMemo(() => {
    if (!data) return [];
    const records = [...(data.gpsRoutes?.[selectedRoute] ?? data.gps)];
    if (selectedRoute === "30" && data.simulatedGpsJump) records.splice(81, 0, data.simulatedGpsJump);
    return records;
  }, [data, selectedRoute]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setMessage("در حال اتصال به سرور مرکزی…");
    try {
      const body = await authApi.login({ email, password });
      if (body.user?.role !== "TECHNICIAN") throw new Error("این حساب، حساب تکنسین نیست.");
      const current = await authApi.me(); await cacheTechnicianProfile(current.user);
      setToken(body.token); setMessage(`خوش آمدید ${body.user.name}. توکن فقط تا پایان این نشست در حافظه نگهداری می‌شود.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "ارتباط با سرور برقرار نشد."); }
  }

  async function syncNow() {
    const apiBase = server.replace(/\/api\/?$/, "");
    const result = await synchronize({ apiBase, getToken: () => token || getAccessToken(), onState: setNetworkState });
    setMessage(`همگام‌سازی واقعی پایان یافت: ${result.synced} تأییدشده، ${result.retrying} در انتظار تلاش مجدد، ${result.failed} ناموفق، ${result.conflicts} تعارض.`);
  }

  function startReplay() {
    if (!data) return;
    engine.current?.stop();
    if (!continueChunkStart.current) { lastAccepted.current = undefined; latestGpsRef.current = null; sensorWindow.current = []; lastTelemetryWindow.current = 0; setGpsResults([]); setAcceptedGps(null); setActivityResult(null); }
    continueChunkStart.current = false;
    const records = timeline === "gps" ? gpsRecords : data.accelerometer;
    if (!records.length) { setMessage("بخش انتخاب‌شده رکوردی ندارد. یک محدوده نمونه دیگر انتخاب کنید."); return; }
    wallStart.current = Date.now();
    const startAt = Math.min(playbackPosition, Math.max(0, records.length - 1));
    const firstTimestamp = timeline === "gps" ? timestampToReplayMs((records[startAt] as GPSRecord).timestamp) : (records[startAt] as AccelerometerRecord).timestampMs;
    const next = new ReplayEngine<GPSRecord | AccelerometerRecord>(records, {
      timestampMs: (record) => "timestamp" in record ? timestampToReplayMs(record.timestamp) : record.timestampMs,
      onRecord: async (record, recordIndex) => {
        const replayTimestamp = new Date().toISOString();
        let event: Record<string, unknown> | null = null;
        if ("latitude" in record) {
          const virtualNow = firstTimestamp + (Date.now() - wallStart.current) * speed;
          const validation = validateGPSPoint(record, lastAccepted.current, virtualNow, defaultGPSFilterConfig);
          setCurrentGps(record); setGpsResults((results) => [...results, validation]);
          if (validation.accepted) {
            lastAccepted.current = record; setAcceptedGps(record); latestGpsRef.current = record;
            event = datasetTelemetry(record.sourceRecordId, replayTimestamp, record.timestamp, record, null, null, validation);
          }
        } else {
          setCurrentAcceleration(record); sensorWindow.current = [...sensorWindow.current, record].slice(-defaultActivityThresholds.windowSize);
          const result = classifyActivity(sensorWindow.current); setActivityResult(result);
          // HAPT has 50 Hz raw samples and no source timestamps. Emit one activity
          // record per completed sliding window, preserving the contributing range.
          if (sensorWindow.current.length >= defaultActivityThresholds.windowSize && record.sourceSampleNumber - lastTelemetryWindow.current >= defaultActivityThresholds.stepSize) {
            lastTelemetryWindow.current = record.sourceSampleNumber;
            const gps = latestGpsRef.current;
            event = {
              id: `dataset:${selectedHapt}:window:${sensorWindow.current[0]!.sourceSampleNumber}-${record.sourceSampleNumber}`,
              source: ["HAPT_DATASET", ...(gps ? ["UCI_GPS_354"] : [])], eventType: "sensor.dataset-replay",
              occurredAt: replayTimestamp, latitude: gps?.latitude ?? null, longitude: gps?.longitude ?? null, accuracyM: gps?.accuracyM ?? null,
              activityState: result.automatic, batteryLevel: null, temperatureC: null,
              payload: { isSimulated: true, replayTimestamp, gpsOriginalTimestamp: gps?.timestamp ?? null,
                accelerometer: { x: record.x, y: record.y, z: record.z, units: "g", originalTimestamp: null, sampleIndex: record.sourceSampleNumber,
                  sampleRange: [sensorWindow.current[0]!.sourceSampleNumber, record.sourceSampleNumber], groundTruthActivity: record.label ?? null,
                  predictedActivity: result.automatic, magnitude: result.features?.meanMagnitude ?? null } }
            };
          }
        }
        if (event) await persistDatasetTelemetry(event);
      },
      onChange: (value) => {
        setSnapshot(value); setPlaybackPosition(value.index);
        if (value.status !== "completed") return;
        const pageCount = timeline === "gps" ? data.gps.length : data.accelerometer.length;
        const total = timeline === "gps" ? availableDatasets.find((item) => item.id === `gps-track-${selectedRoute}`)?.samples ?? 0 : availableDatasets.find((item) => item.id === selectedHapt)?.samples ?? 0;
        const offset = timeline === "gps" ? gpsOffset : sampleOffset;
        if (pageCount > 0 && offset + pageCount < total) {
          const nextOffset = offset + pageCount;
          continueChunkStart.current = true;
          continueTarget.current = timeline === "gps" ? { gpsOffset: nextOffset, sampleOffset } : { gpsOffset, sampleOffset: nextOffset };
          if (timeline === "gps") setGpsOffset(nextOffset); else setSampleOffset(nextOffset);
          setPlaybackPosition(0);
        } else void flushDatasetTelemetry();
      },
    });
    next.setSpeed(speed); next.seek(startAt); engine.current = next; next.start(); setMessage(timeline === "gps" ? "بازپخش GPS فعال شد. زمان منبع بدون منطقه زمانی نگه داشته شده و با خط GPS هم‌زمان فرض نمی‌شود." : "بازپخش شتاب‌سنج بر پایه زمان مشتق‌شده از نرخ ۵۰ هرتز فعال شد؛ این خط زمانی با GPS هم‌زمان فرض نمی‌شود.");
  }

  function pauseReplay() { engine.current?.pause(); }
  function resumeReplay() { engine.current?.resume(); }
  function stopReplay() { engine.current?.stop(); void flushDatasetTelemetry(); }
  function resetReplay() { continueTarget.current = null; continueChunkStart.current = false; engine.current?.reset(); setPlaybackPosition(0); lastAccepted.current = undefined; latestGpsRef.current = null; sensorWindow.current = []; lastTelemetryWindow.current = 0; setCurrentGps(null); setAcceptedGps(null); setCurrentAcceleration(null); setActivityResult(null); setGpsResults([]); }

  const latestBattery = currentGps?.simulation?.batteryLevel ?? currentAcceleration?.simulation?.batteryLevel ?? null;
  const latestTemperature = currentGps?.simulation?.temperatureC ?? currentAcceleration?.simulation?.temperatureC ?? null;
  const policy = latestBattery === null || latestTemperature === null
    ? { temperatureState: "normal" as const, samplingIntervalMs: 1_000, recordsPerBatch: 10, reason: ["sensor_values_unavailable", urgent ? "urgent_freshness_override" : "fixed_baseline_batching"] }
    : decidePowerPolicy(latestBattery, latestTemperature, urgent);
  const acceptedCount = gpsResults.filter((item) => item.accepted).length;
  const rejectedCount = gpsResults.length - acceptedCount;
  const reasons = Object.entries(gpsResults.flatMap((item) => item.reasons).reduce<Record<string, number>>((acc, reason) => { acc[reason] = (acc[reason] ?? 0) + 1; return acc; }, {}));
  const automatic = activityResult?.automatic ?? "MISSING_DATA";
  const decision = applyActivityOverride(automatic, override || null);
  const currentGpsEvents = gpsRecords;
  const adaptivePlan = useMemo(() => {
    if (latestBattery === null || latestTemperature === null) {
      const batches: GPSRecord[][] = [];
      for (let offset = 0; offset < currentGpsEvents.length; offset += 10) batches.push(currentGpsEvents.slice(offset, offset + 10));
      return { records: currentGpsEvents, batches, policyChanges: [] as Array<{ atRecord: number; policy: ReturnType<typeof decidePowerPolicy> }> };
    }
    return planAdaptiveBatches(currentGpsEvents, urgent);
  }, [currentGpsEvents, urgent, latestBattery, latestTemperature]);
  const comparison = { totalRecords: gpsRecords.length, fixedRequests: httpCounts.fixed, adaptiveRequests: httpCounts.adaptive, batches: httpCounts.batches, reductionPercentage: httpCounts.fixed === 0 ? 0 : ((httpCounts.fixed - httpCounts.adaptive) / httpCounts.fixed) * 100 };

  async function transmit() {
    setNetworkBusy(true); setTransmittedCount(0); setPolicyChanges(adaptivePlan.policyChanges.map(({ atRecord, policy: chosen }) => ({ atRecord, samplingIntervalMs: chosen.samplingIntervalMs, recordsPerBatch: chosen.recordsPerBatch, reason: chosen.reason })));
    let requestCount = 0; let batchCount = 0;
    const source = transmitMode === "FIXED" ? currentGpsEvents : adaptivePlan.records;
    const validById = new Map<string, GPSValidation>(); let previousValid: GPSRecord | undefined;
    for (const point of currentGpsEvents) {
      const validation = validateGPSPoint(point, previousValid, timestampToReplayMs(point.timestamp) + 1_000, defaultGPSFilterConfig);
      validById.set(point.sourceRecordId, validation);
      if (validation.accepted) previousValid = point;
    }
    try {
      const groups = (transmitMode === "FIXED" ? source.map((point) => [point]) : adaptivePlan.batches).flatMap((group) => {
        const chunks: GPSRecord[][] = [];
        for (let offset = 0; offset < group.length; offset += 50) chunks.push(group.slice(offset, offset + 50));
        return chunks;
      });
      const queuedIds: string[] = [];
      for (const group of groups) {
        const events: TelemetryEvent[] = group.map((point) => {
          const validation = validById.get(point.sourceRecordId)!;
          const battery = point.simulation?.batteryLevel;
          const temperature = point.simulation?.temperatureC;
          return { ...gpsToTelemetry(point, "UNCERTAIN", typeof battery === "number" ? battery : null, typeof temperature === "number" ? temperature : null, validation), id: `dataset:UCI_GPS_354:${point.sourceRecordId}` };
        });
        const idempotencyKey = crypto.randomUUID(); const requestId = crypto.randomUUID();
        requestCount++; batchCount++;
        const queued = await enqueueTelemetryBatch(events, { idempotencyKey, requestId });
        queuedIds.push(...(queued.telemetryIds ?? []));
      }
      const apiBase = server.replace(/\/api\/?$/, "");
      const result = await synchronize({ apiBase, getToken: () => token || getAccessToken() });
      const telemetryRows = await getAll<{ status?: string; state?: string; event: unknown } & { id: string }>("telemetry");
      const queuedIdSet = new Set(queuedIds);
      const sent = telemetryRows.filter((row) => queuedIdSet.has(row.id) && (row.status ?? row.state) === "SYNCED").length;
      setTransmittedCount(sent);
      setHttpCounts((counts) => ({ ...counts, [transmitMode === "FIXED" ? "fixed" : "adaptive"]: requestCount, batches: transmitMode === "ADAPTIVE" ? batchCount : counts.batches }));
      setMessage(`${source.length} رکورد ابتدا در IndexedDB ذخیره شد؛ ${result.synced} عملیات دسته‌ای در سرور تأیید شد، ${result.retrying} مورد در صف ماند.`);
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
      <label>مسیر GPS<select value={`gps-track-${selectedRoute}`} onChange={(e) => { setSelectedRoute(e.target.value.replace("gps-track-", "")); setGpsOffset(0); setPlaybackPosition(0); }} style={field}>{availableDatasets.filter((dataset) => dataset.kind === "gps").map((dataset) => <option key={dataset.id} value={dataset.id}>{dataset.title} · {dataset.samples?.toLocaleString()} نقطه</option>)}</select></label>
      <label>شروع بخش GPS<input type="number" min="0" max="50000000" value={gpsOffset} onChange={(e) => { setGpsOffset(Math.max(0, Number(e.target.value) || 0)); setPlaybackPosition(0); }} style={field} /></label>
      <label>ضبط شتاب‌سنج<select value={selectedHapt} onChange={(e) => { setSelectedHapt(e.target.value); setPlaybackPosition(0); }} style={field}>{availableDatasets.filter((dataset) => dataset.kind === "accelerometer").map((dataset) => <option key={dataset.id} value={dataset.id}>{dataset.title} · {dataset.samples?.toLocaleString()} نمونه · {dataset.samplingHz}Hz · {dataset.units}</option>)}</select></label>
      <label>شروع بازه نمونه HAPT<input type="number" min="0" max="5000000" value={sampleOffset} onChange={(e) => { setSampleOffset(Math.max(0, Number(e.target.value) || 0)); setPlaybackPosition(0); }} style={field} /></label>
      <label>محور بازپخش<select value={timeline} onChange={(e) => setTimeline(e.target.value as Timeline)} style={field}><option value="gps">فقط GPS</option><option value="accelerometer">فقط شتاب‌سنج</option></select></label>
    </div><div style={controls}><label>سرعت <input type="range" min="0.25" max="16" step="0.25" value={speed} onChange={(e) => { const value = Number(e.target.value); setSpeed(value); engine.current?.setSpeed(value); }} /> {speed}×</label><button style={button} onClick={startReplay} disabled={!data}>شروع / ادامه از موقعیت ذخیره‌شده</button><button style={secondary} onClick={pauseReplay}>مکث</button><button style={secondary} onClick={resumeReplay}>ادامه</button><button style={secondary} onClick={stopReplay}>توقف</button><button style={secondary} onClick={resetReplay}>بازنشانی</button></div><div style={progressTrack}><div style={{ ...progressFill, width: `${Math.min(100, snapshot.progress * 100)}%` }} /></div><small>{snapshot.status} · رکورد {snapshot.index} / {timeline === "gps" ? gpsRecords.length : data?.accelerometer.length ?? 0} · HAPT samples {sampleOffset + 1}–{sampleOffset + 500}</small>
      <p style={muted}>{availableDatasets.find((dataset) => dataset.id === `gps-track-${selectedRoute}`)?.source} · {availableDatasets.find((dataset) => dataset.id === selectedHapt)?.source}<br />فیلدهای GPS: id, latitude, longitude, track_id, time؛ دقت GPS در فایل نیست. HAPT: X/Y/Z بر حسب g، برچسب‌های segment و 50 Hz؛ timestamp اصلی ندارد. GPS و HAPT ضبط‌های مستقل هستند.</p>
    </section>
    <section style={panel}><div style={sectionHeading}><h2>وضعیت تله‌متری شبیه‌سازی</h2><span>{networkState === "OFFLINE" ? "مرورگر آفلاین" : networkState === "SERVER_UNAVAILABLE" ? "سرور در دسترس نیست" : networkState === "SYNCHRONIZING" ? "در حال همگام‌سازی" : networkState}</span></div><div style={controls}><Metric label="در انتظار" value={String(telemetryCounts.PENDING)} /><Metric label="تأییدشده سرور" value={String(telemetryCounts.SYNCED)} /><Metric label="ناموفق/تعارض" value={String(telemetryCounts.FAILED)} /><button style={button} onClick={() => void syncNow()}>همگام‌سازی اکنون</button></div><p style={muted}>هر رکورد ابتدا در Dexie ذخیره می‌شود. اتصال مرورگر به تنهایی دسترسی سرور را اثبات نمی‌کند؛ وضعیت بالا از تلاش واقعی HTTP به‌روز می‌شود.</p></section>
    <section style={grid2}>
      <article style={panel}><h2>GPS و موقعیت پذیرفته‌شده</h2><p>موقعیت فعلی محلی: {acceptedGps ? `${acceptedGps.latitude.toFixed(6)}, ${acceptedGps.longitude.toFixed(6)}` : "هنوز نقطه پذیرفته‌شده‌ای نیست"}</p><p>پیش‌نمایش رکورد: {currentGps?.sourceRecordId ?? "—"} · {currentGps?.simulated ? "داده شبیه‌سازی‌شده" : "مختصات اصلی"}</p><p>رکوردها: {gpsResults.length} · پذیرفته محلی: {acceptedCount} · ردشده: {rejectedCount}</p><p>مسیر منبع: track {selectedRoute} · دقت: {currentGps?.accuracyM ?? "—"}m ({currentGps?.accuracySource ?? "—"})</p>{reasons.length > 0 && <ul>{reasons.map(([reason, count]) => <li key={reason}>{reason}: {count}</li>)}</ul>}<p style={muted}>نقاط تاریخی با ساعت مجازی بازپخش ارزیابی می‌شوند. نقطه ردشده هرگز موقعیت پذیرفته‌شده را تغییر نمی‌دهد.</p></article>
      <article style={panel}><h2>طبقه‌بندی فعالیت · HAPT</h2><p>رکورد: {currentAcceleration?.sourceRecordId ?? "—"} · زمان: {currentAcceleration ? `${currentAcceleration.timestampMs}ms (مشتق‌شده از نرخ ۵۰ هرتز)` : "—"}</p><p>شتاب: {currentAcceleration ? `x ${currentAcceleration.x.toFixed(4)} · y ${currentAcceleration.y.toFixed(4)} · z ${currentAcceleration.z.toFixed(4)} g` : "—"}</p><p>خودکار: <b>{automatic}</b> · برچسب اصلی این نمونه: <b>{currentAcceleration?.label ?? "—"}</b> · انتخاب‌شده: <b>{decision.selected}</b> · بازنویسی دستی: {decision.userOverride ? "بله" : "خیر"}</p>{activityResult?.features && <p>واریانس اندازه: {activityResult.features.varianceMagnitude.toFixed(6)} · تغییر میانگین: {activityResult.features.meanAbsoluteChange.toFixed(5)}</p>}<label>تنظیم دستی فعالیت<select value={override} onChange={(e) => setOverride(e.target.value as typeof override)} style={field}><option value="">بدون بازنویسی</option><option value="STATIONARY">STATIONARY</option><option value="WALKING">WALKING</option><option value="UNCERTAIN">UNCERTAIN</option></select></label><p>مقادیر باتری، دما و داده ازدست‌رفته در منبع HAPT موجود نیستند.</p></article>
    </section>
    <section style={panel}><div style={sectionHeading}><h2>سیاست باتری و دما</h2><label><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> مأموریت فوری فعال</label></div><div style={grid4}><Metric label="باتری" value={latestBattery === null ? "در منبع موجود نیست" : `${latestBattery.toFixed(1)}%`} /><Metric label="دما" value={latestTemperature === null ? "در منبع موجود نیست" : `${latestTemperature.toFixed(1)}°C`} /><Metric label="نمونه‌برداری" value={`${policy.samplingIntervalMs}ms`} /><Metric label="اندازه دسته" value={`${policy.recordsPerBatch} رکورد`} /></div><p>{policy.reason.join(" · ")}</p><p style={muted}>چون این ضبط‌ها باتری و دمای دستگاه را ندارند، سیاست از اندازه دسته پایه استفاده می‌کند و مقدار حسگر حدس نمی‌زند.</p></section>
    <section style={panel}><div style={sectionHeading}><h2>صف‌گذاری GPS و مقایسه دسته‌بندی</h2><select value={transmitMode} onChange={(e) => setTransmitMode(e.target.value as "FIXED" | "ADAPTIVE")} style={field}><option value="FIXED">FIXED · مورد آزمایشی تک‌نقطه‌ای</option><option value="ADAPTIVE">ADAPTIVE · دسته‌بندی تطبیقی</option></select></div><p>مجموع رکوردهای GPS در بخش انتخاب‌شده: {gpsRecords.length} · رکوردهای این اجرا که سرور تأیید کرد: {transmittedCount}</p><p>دسته‌های ثبت‌شده FIXED: {httpCounts.fixed} · ADAPTIVE: {httpCounts.adaptive} · اندازه دسته تخمینی: {httpCounts.batches}</p><p>کاهش تخمینی تعداد درخواست‌ها از روی اندازه دسته: {comparison.reductionPercentage.toFixed(1)}%</p><button style={button} disabled={networkBusy || !data} onClick={() => void transmit()}>{networkBusy ? "در حال ذخیره و تلاش برای همگام‌سازی…" : `ذخیره محلی و همگام‌سازی ${transmitMode}`}</button>{policyChanges.length > 0 && <details><summary>تغییرهای سیاست ({policyChanges.length})</summary><ul>{policyChanges.map((item) => <li key={item.atRecord}>رکورد {item.atRecord}: هر {item.samplingIntervalMs}ms · دسته {item.recordsPerBatch} · {item.reason.join(", ")}</li>)}</ul></details>}<p style={muted}>این کار موارد موجود در بخش GPS انتخاب‌شده را به‌صورت dataset replay در Dexie ثبت می‌کند. API فعلی ممکن است accuracy مفقود را رد کند؛ رویداد و دلیل خطا در صف محلی باقی می‌مانند. رفتار backend درباره تغییر موقعیت زنده برای رویدادهای dataset replay باید اصلاح شود.</p></section>
    <section style={panel}><div style={sectionHeading}><h2>ارزیابی با برچسب‌های اصلی</h2><a href="/data/evaluation-report.json">گزارش JSON</a></div><p>پنجره‌ها: {evaluation?.evaluatedWindows ?? "—"} · دقت اندازه‌گیری‌شده: {evaluation ? `${(evaluation.accuracy * 100).toFixed(1)}%` : "—"} · recording: exp01_user01.</p><p>گروه‌های اصلی label از فایل labels.txt به WALKING، STATIONARY و UNCERTAIN نگاشت شده‌اند. این دقت مربوط به یک recording است و تعمیم‌پذیری مدل را نشان نمی‌دهد.</p></section>
    <p role="status" aria-live="polite" style={status}>{message}</p>
  </main>;
}

function Metric({ label, value }: { label: string; value: string }) { return <div style={metric}><small>{label}</small><strong>{value}</strong></div>; }

function datasetTelemetry(id: string, replayTimestamp: string, originalTimestamp: string, point: GPSRecord, activity: string | null, acceleration: AccelerometerRecord | null, validation: GPSValidation) {
  return {
    id: `dataset:UCI_GPS_354:${id}`, source: ["UCI_GPS_354", ...(acceleration ? ["HAPT_DATASET"] : [])],
    eventType: "sensor.dataset-replay", occurredAt: replayTimestamp, replayTimestamp,
    latitude: point.latitude, longitude: point.longitude, accuracyM: point.accuracyM ?? null,
    activityState: activity ?? "UNCERTAIN", batteryLevel: null, temperatureC: null,
    payload: { isSimulated: true, originalTimestamp, gpsSourceRecordId: point.sourceRecordId, trackId: point.trackId,
      accelerometer: acceleration ? { x: acceleration.x, y: acceleration.y, z: acceleration.z, units: "g", originalTimestamp: null, sampleIndex: acceleration.sourceSampleNumber, groundTruthActivity: acceleration.label ?? null } : null,
      accuracySource: point.accuracyM === undefined ? "unavailable_in_source" : point.accuracySource ?? "original", localValidation: validation }
  };
}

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
