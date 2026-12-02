export type ReplayStatus = "idle" | "playing" | "paused" | "stopped" | "completed";
export interface ReplaySnapshot<T> { status: ReplayStatus; index: number; progress: number; speed: number; current?: T }
export interface ReplayOptions<T> { timestampMs: (record: T) => number; onRecord: (record: T, index: number) => void | Promise<void>; onChange?: (snapshot: ReplaySnapshot<T>) => void }

export class ReplayEngine<T> {
  private status: ReplayStatus = "idle";
  private index = 0;
  private speed = 1;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private readonly records: readonly T[], private readonly options: ReplayOptions<T>) {}
  snapshot(): ReplaySnapshot<T> { return { status: this.status, index: this.index, progress: this.records.length ? this.index / this.records.length : 0, speed: this.speed, ...(this.index > 0 ? { current: this.records[this.index - 1] } : {}) }; }
  setSpeed(speed: number) { if (!Number.isFinite(speed) || speed < 0.25 || speed > 16) throw new RangeError("Replay speed must be from 0.25× to 16×"); this.speed = speed; this.emit(); }
  seek(index: number) { if (!Number.isInteger(index) || index < 0 || index > this.records.length) throw new RangeError("Replay position is outside the loaded chunk"); this.clearTimer(); this.index = index; this.emit(); }
  start() { if (this.status === "playing") return; if (this.status === "completed" || this.status === "stopped") this.index = 0; this.status = "playing"; this.emit(); void this.tick(); }
  pause() { if (this.status !== "playing") return; this.clearTimer(); this.status = "paused"; this.emit(); }
  resume() { if (this.status === "paused") { this.status = "playing"; this.emit(); void this.tick(); } }
  stop() { this.clearTimer(); this.status = "stopped"; this.index = 0; this.emit(); }
  reset() { this.clearTimer(); this.status = "idle"; this.index = 0; this.emit(); }
  private async tick() {
    if (this.status !== "playing") return;
    if (this.index >= this.records.length) { this.status = "completed"; this.emit(); return; }
    const currentIndex = this.index; const record = this.records[currentIndex]!; this.index++;
    await this.options.onRecord(record, currentIndex);
    if (this.status !== "playing") return;
    this.emit();
    if (this.index >= this.records.length) { this.status = "completed"; this.emit(); return; }
    const delta = Math.max(0, this.options.timestampMs(this.records[this.index]!) - this.options.timestampMs(record));
    this.timer = setTimeout(() => { void this.tick(); }, Math.min(2_147_000_000, delta / this.speed));
  }
  private emit() { this.options.onChange?.(this.snapshot()); }
  private clearTimer() { if (this.timer) clearTimeout(this.timer); this.timer = undefined; }
}
