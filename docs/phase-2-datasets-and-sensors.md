# Phase 2: dataset integration and sensor processing

## Source inspection

The requested `datasets/` folder was not present. The original source files are preserved under `moreData/clientData/`:

- GPS #354: `gps+trajectories/GPS Trajectory/go_track_trackspoints.csv` has 18,107 rows and columns `id, latitude, longitude, track_id, time`; `go_track_tracks.csv` has 163 route metadata rows. Times are local timestamps documented as GMT-3. Coordinates are decimal degrees. There is no per-point GPS accuracy field.
- HAPT #341: raw files `RawData/acc_expXX_userYY.txt` are three whitespace-separated accelerometer axes in g at 50 Hz. Raw samples have no timestamps. `RawData/labels.txt` contains experiment, user, activity ID, and inclusive 1-based start/end sample indexes. `activity_labels.txt` defines IDs 1–12. `README.txt` documents 128-sample, 2.56-second windows and 50% overlap for the supplied windowed dataset.
- HAPT `Train` and `Test` also contain 561-feature windows, labels, and subject IDs; these are not substituted for the raw time series. The HAPT README reports no missing values. Synthetic missing intervals are introduced only in prepared replay overlays.
- The GPS source directory contains a ZIP and RAR archive in addition to extracted CSVs. The extracted point and route CSV files are used by the deterministic preparation script.

Source documentation: [UCI HAPT #341](https://archive.ics.uci.edu/dataset/341/smartphone+based+recognition+of+human+activities+and+postural+transitions) and [UCI GPS #354](https://archive.ics.uci.edu/dataset/354/gps+trajectories). Both UCI pages list CC BY 4.0; retain attribution when redistributing prepared derivatives.

## Prepared offline data

Run `npm run sensor:prepare` or `node apps/technician-client/scripts/prepare-datasets.mjs`. It streams source rows and deterministically writes `apps/technician-client/public/data/prepared-datasets.json` without editing source files.

- HAPT experiment 1, user 1, source samples 250–749: 500 consecutive rows, all within original activity label 5 (`STANDING`). Each `sourceRecordId` retains its experiment, user, and 1-based sample number. Replay-relative time is derived at 20 ms per sample and is not represented as an original timestamp.
- GPS route 30: 646 source points; route 41 is also available for route selection. Original `id`, coordinates, and timestamps are retained. The GPS time receives the documented `-03:00` offset for parsing.
- Per-point GPS accuracy, battery, temperature, one 5-sample sensor outage, and an artificial GPS jump are generated deterministically and marked as simulated. The jump and all simulated fields are distinguishable from original measurements.
- Prepared JSON is about 0.7 MB, suitable for offline development use.

`npm run sensor:evaluate` regenerates `evaluation-report.json` using every complete 128-sample window at 64-sample steps in `acc_exp01_user01.txt`, labeled from the real ranges in `RawData/labels.txt`. The explicit mapping is IDs 1–3 → WALKING, 4–6 → STATIONARY, and 7–12 → UNCERTAIN. Threshold baseline evaluation: 242 windows, 86.4% accuracy. Confusion rows (truth) are STATIONARY `{STATIONARY:73,WALKING:12,UNCERTAIN:4}`, WALKING `{0,134,0}`, and UNCERTAIN `{0,17,2}`. This is a one-recording baseline with overlapping correlated windows, not a held-out model accuracy claim.

## Processing behavior

- `src/lib/datasets/readers.ts` parses streamed CSV/text chunks, raw accelerometer axes, original HAPT label ranges, activity names, and metadata.
- `src/lib/sensors/gps-filter.ts` validates coordinate range, replay-relative age (120 seconds), 80 m accuracy, distance, and implied speed (18 m/s); jumps over 500 m are also rejected. It returns explicit rejection reason codes and only an accepted point becomes the next location reference.
- `src/lib/sensors/activity.ts` calculates vector magnitude and sliding-window magnitude mean, variance, standard deviation, range, and mean absolute change. Stable windows are STATIONARY, sufficiently variable windows WALKING, borderline or partial-gap windows UNCERTAIN, and windows with no available samples MISSING_DATA. Gravity remains in the raw magnitude, so thresholds are intentionally explainable and conservative.
- Manual choice is kept beside the automatic result. It cannot change a MISSING_DATA sensor state.
- `src/lib/sensors/power-policy.ts` reduces sampling and lengthens batches at low battery or warm/critical temperature. Urgent work keeps normal sampling and uses short batches. The prepared route offers a deterministic falling-battery scenario.
- `src/lib/sensors/replay-engine.ts` controls timeline selection, speed, progress, pause/resume, stop, and reset. GPS source timestamps and HAPT derived relative time are replayed as separate timelines; no cross-dataset synchronization is implied.
- FIXED sends one HTTP call per point; ADAPTIVE samples from the same route and sends policy-sized batches. UI counts increment only after successful HTTP requests. Server identity is taken from the bearer token; client-supplied technician identity is not accepted.
- Historical GPS events are persisted as telemetry with validation reasons, but do not replace the live `TechnicianLocation`. Rejected points likewise cannot replace the last accepted location.

## API additions

- `POST /api/telemetry` persists one authenticated technician event.
- `POST /api/telemetry/batch` persists 1–100 authenticated events per HTTP request for adaptive transmission. It calls the same server-side validation path per event.

Battery and temperature may be omitted or null; no missing sensor value is fabricated. Out-of-range battery/temperature values remain in telemetry with validation warnings. GPS validation failure or historic timestamps prevent latest-location updates.
