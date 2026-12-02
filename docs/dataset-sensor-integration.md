# Dataset sensor replay

## Source data inspected

`DATASET_ROOT` defaults to `../../moreData/clientData` relative to the Technician app process; set it to `/moreData/clientData` in deployment when that is the mounted path. The files remain on the Technician host. Browser code uses only the restricted same-origin `/api/datasets` routes and never receives a filesystem path.

| Source | Actual format and fields | Timing / units | Selection |
| --- | --- | --- | --- |
| `gps+trajectories/GPS Trajectory/go_track_trackspoints.csv` | Quoted CSV header `id, latitude, longitude, track_id, time`; coordinates are decimal degrees; 18,107 point rows and 163 track IDs. | `time` is a source string like `2014-09-13 07:24:32`; it has no timezone in the CSV. There is no accuracy field. | Any discovered `gps-track-{id}`. The catalog reports per-track record count; points are sorted by source timestamp and original file order. |
| `smartphone+based+recognition+of+human+activities+and+postural+transitions/RawData/acc_expXX_userYY.txt` | Whitespace-separated X/Y/Z numeric triples; 61 files, 1,122,772 samples total, all scanned rows had three finite axes. | README documents 50 Hz and units `g`; raw rows have no wall-clock timestamp. The replay-relative offset is `(sampleIndex - 1) / 50`; `originalTimestamp` remains `null`. | Any discovered experiment/user recording. `labels.txt` uses experiment, user, activity ID, inclusive 1-based start/end sample. `activity_labels.txt` defines 12 activity names. |

GPS track metadata is available in `go_track_tracks.csv` (`id`, Android ID, speed, time, distance, ratings, car/bus and line fields); metadata is descriptive and is not mixed into coordinate samples. The source tree also includes derived HAPT feature windows and gyroscope data; neither is treated as raw accelerometer readings. GPS and HAPT recordings can be from different people, devices, and times, so their original timelines are never aligned.

## Routes and data validation

- `GET /api/datasets` discovers the fixed set of GPS tracks and HAPT raw accelerometer recordings, with counts, field lists, files, source, units, labels, and timestamp basis.
- `GET /api/datasets/[datasetId]` returns one catalog entry.
- `GET /api/datasets/[datasetId]/data?offset=N&limit=1..500` streams a bounded read from the whitelisted source file and returns normalized rows. IDs are regex validated, paths are resolved beneath `DATASET_ROOT`, and no browser-supplied path is accepted.

GPS records are checked for required IDs, valid source timestamp shape, finite latitude/longitude and legal coordinate ranges. Rejected reasons and source row references are returned in the chunk response; the reader does not invent accuracy. The coordinates and original timestamp string are retained. The source files scanned for this integration had no invalid coordinates/timestamps and two exact duplicate points in total. GPS movement filters also report stale points, non-increasing time, large jumps, and implausible speed during replay; rejected points remain visible in the UI counts/reasons.

HAPT parsing validates three finite axes, retains the 1-based source sample number, and applies labels only when a sample falls inside the label file’s inclusive range. Acceleration remains in original `g` units. There is no fabricated measurement timestamp, battery reading, temperature, or GPS accuracy.

## Activity estimation and replay

Activity classification uses a sliding window over acceleration magnitude `sqrt(x²+y²+z²)`. The default window is 128 samples (2.56 seconds at 50 Hz) and step is 64 samples (1.28 seconds). It uses magnitude variance and mean absolute change: low variance maps to `STATIONARY`; variance and change over configured thresholds map to `WALKING`; intermediate/insufficient windows map to `UNCERTAIN`; unusable windows map to `MISSING_DATA`. Thresholds live in `src/lib/sensors/activity.ts`. The HAPT segment label is retained as ground truth separately; no ground-truth label is copied into the prediction. The current UI evaluation report is a separate prepared evaluation artifact and is not an accuracy claim for arbitrary selected recordings.

GPS points and accelerometer windows replay as independent selections. Playback speed scales the delay between source points. HAPT replays process a bounded 500-sample API chunk and retain only the selected chunk in UI state. Replay time is separate from original timestamps. Combined payloads are explicitly marked `isSimulated`; GPS source timestamps and HAPT sample ranges/indices remain in the payload. Replaying a source sample/window uses a deterministic event ID, avoiding duplicate queue entries when the same selection is replayed again. Original dataset files are never copied into Dexie.

## Local persistence and synchronization

Each processed GPS point or completed HAPT activity window is normalized and saved to the Dexie `telemetryQueue` with `PENDING` status before it is eligible for upload. Events retain source IDs, source timestamps or sample indices, replay timestamp, nullable accuracy, axes, prediction and ground-truth fields. A batch operation is created from up to 50 eligible persisted events; partial batches are flushed at replay stop/completion and before a synchronization run. The Sync Engine posts to the existing `POST /api/telemetry/batch` route, reuses the saved operation idempotency key on retry, and marks only events with explicit server-persisted IDs as `SYNCED`. Network failures and rejected responses remain available locally.

The current backend `telemetrySchema` requires numeric `accuracyM` and GPS coordinates. HAPT-only windows and GPS points with no accuracy are valid local events but do not satisfy that API contract. The client preserves them without fabricating fields; backend validation can leave them `FAILED` until the backend adds nullable accuracy and an explicit accelerometer/dataset-replay event contract. For replay events `occurredAt` is the actual emission/replay instant required by the current API; source measurement time remains separately identified in payload. The backend must ensure dataset-replay events do not update a technician’s live location as if they were physical sensor data. No backend change is claimed here.

Battery and temperature remain `null` because neither selected source provides those readings. GPS accuracy remains `null`. The UI labels this mode as dataset-based simulation, not physical hardware.

## Adding a dataset

Add the known source directory/file pattern to `src/lib/datasets/server.ts`, whitelist its generated dataset ID, and define its actual fields, units, timestamp basis, and source in catalog metadata. Keep reading server-side with streaming/chunked APIs, validate rows while retaining rejection reasons, and add small fixtures from the real source. Do not accept arbitrary browser paths or publish raw file copies into `public/` or IndexedDB.

## Limitations

- No GPS accuracy or wall-clock timezone is present in the point CSV.
- HAPT raw acceleration has sample order and a documented frequency, but no original timestamps or GPS relationship.
- The existing backend telemetry schema cannot accept all truthful dataset samples until nullable accuracy and non-GPS activity records are supported.
- One currently selected bounded HAPT chunk is replayed at a time; the UI does not load an entire 1.1-million-sample corpus into memory.
- Browser refresh preserves telemetry already written to Dexie; replay position metadata is separate from original datasets.
