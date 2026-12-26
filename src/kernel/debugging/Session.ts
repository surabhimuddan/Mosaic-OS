import { oversize, type Command, type CommandResult } from '../core/Commands';
import type { LogEvent, SimEvent } from '../core/EventTypes';
import { Kernel } from '../core/Kernel';
import type { SystemConfig } from '../core/SystemConfig';
import type { Instr, KernelState, Time } from '../core/types';
import { Recorder } from '../metrics/Timeline';

/** A command plus exactly where in the run it was applied. */
export interface JournalEntry {
  step: number;
  time: Time;
  command: Command;
}

export interface SavedRun {
  format: 'mosaic-run';
  version: 1;
  name: string;
  config: SystemConfig;
  journal: JournalEntry[];
  /** Where the run had got to when it was saved. */
  step: number;
  time: Time;
  /** Hash of the final state, checked after a restore. */
  fingerprint: string;
}

interface Snapshot {
  step: number;
  /** Journal entries already applied. */
  journalIndex: number;
  state: KernelState;
}

const MAX_SNAPSHOTS = 24;
/** Replaying a saved run repeats all of it, so there is a limit to what is worth saving. */
export const MAX_RUN_STEPS = 5_000_000;
export const MAX_JOURNAL = 50_000;

/**
 * Wraps a kernel with what time travel needs: the initial configuration, a journal of external
 * commands and periodic snapshots. Any past step is rebuilt by cloning the nearest earlier snapshot
 * and replaying forward, which works because the kernel is deterministic.
 *
 * Storage is bounded: when the snapshot list fills up, every second one is dropped and the interval
 * doubles, so seeking costs at most one interval of replay.
 */
export class Session {
  readonly kernel: Kernel;
  readonly journal: JournalEntry[] = [];
  private snapshots: Snapshot[] = [];
  private interval: number;

  constructor(config: Partial<SystemConfig>, opts: { interval?: number; recorder?: Recorder } = {}) {
    this.interval = opts.interval ?? 250;
    this.kernel = new Kernel(config, opts.recorder ?? new Recorder());
    this.initialConfig = { ...this.kernel.s.config };
    this.snapshot();
  }

  readonly initialConfig: SystemConfig;

  get step(): number {
    return this.kernel.s.step;
  }

  get snapshotCount(): number {
    return this.snapshots.length;
  }

  dispatch(command: Command): CommandResult {
    const error = oversize(command);
    if (error) return { ok: false, error };
    this.journal.push({ step: this.kernel.s.step, time: this.kernel.s.now, command });
    return this.kernel.dispatch(command);
  }

  stepEvent(): SimEvent | null {
    const e = this.kernel.step();
    this.maybeSnapshot();
    return e;
  }

  /** Advance until some thread completes an instruction (or nothing is left to do). */
  stepInstruction(limit = 10_000): number {
    const before = this.kernel.s.counters.instructions;
    let n = 0;
    while (
      n < limit &&
      this.kernel.s.counters.instructions === before &&
      this.kernel.queue.hasForegroundWork()
    ) {
      this.stepEvent();
      n++;
    }
    return n;
  }

  /** Process events due up to `time`, stopping early after `maxEvents` so a caller can yield. */
  advanceTo(time: Time, maxEvents = Infinity): number {
    const { kernel } = this;
    let n = 0;
    for (let e = kernel.queue.peek(); e && e.time <= time; e = kernel.queue.peek()) {
      if (n++ >= maxEvents) return n;
      this.stepEvent();
    }
    kernel.s.now = Math.max(kernel.s.now, time);
    return n;
  }

  run(maxEvents = 1_000_000): number {
    let n = 0;
    while (this.kernel.queue.hasForegroundWork() && n < maxEvents) {
      this.stepEvent();
      n++;
    }
    return n;
  }

  private maybeSnapshot(): void {
    if (this.kernel.s.step - this.snapshots[this.snapshots.length - 1].step >= this.interval) this.snapshot();
  }

  private snapshot(): void {
    this.snapshots.push({
      step: this.kernel.s.step,
      journalIndex: this.journal.length,
      state: cloneState(this.kernel.s),
    });
    if (this.snapshots.length > MAX_SNAPSHOTS) {
      this.snapshots = this.snapshots.filter((_, i) => i % 2 === 0);
      this.interval *= 2;
    }
  }

  /**
   * The machine as it was right after `step` events, without touching the live kernel.
   * Commands issued at the target step are included, because they happened before the next event.
   */
  stateAt(step: number): KernelState {
    const target = Math.max(0, Math.min(step, this.kernel.s.step));
    let base = this.snapshots[0];
    for (const s of this.snapshots) if (s.step <= target) base = s;
    return replay(cloneState(base.state), this.journal.slice(base.journalIndex), target).s;
  }

  /** Log entries that existed at a past step. */
  logAt(step: number): LogEvent[] {
    return this.kernel.rec.log.items.filter((e) => e.step <= step);
  }

  save(name: string): SavedRun {
    if (this.step > MAX_RUN_STEPS || this.journal.length > MAX_JOURNAL)
      throw new Error(
        `This run is too long to save: ${this.step} events and ${this.journal.length} commands. Reboot to start a new one.`,
      );
    return {
      format: 'mosaic-run',
      version: 1,
      name,
      config: this.initialConfig,
      journal: structuredClone(this.journal),
      step: this.kernel.s.step,
      time: this.kernel.s.now,
      fingerprint: fingerprint(this.kernel.s),
    };
  }

  /** Re-run a saved journal from boot to the step and time at which it was saved. */
  static restore(run: SavedRun): Session {
    const s = new Session(run.config);
    for (const j of run.journal) {
      s.runTo(j.step, j.time);
      s.dispatch(j.command);
    }
    s.runTo(run.step, run.time);
    return s;
  }

  private runTo(step: number, time: Time): void {
    while (this.kernel.s.step < step && this.stepEvent());
    this.kernel.s.now = Math.max(this.kernel.s.now, time);
  }

  /** A new, independent live session that starts from a past moment of this one, at that moment's time. */
  branch(step: number): Session {
    const at = Math.max(0, Math.min(step, this.step));
    const time = at === this.step ? this.kernel.s.now : this.stateAt(at).now;
    return Session.restore({
      ...this.save('branch'),
      journal: structuredClone(this.journal.filter((j) => j.step <= at)),
      step: at,
      time,
    });
  }
}

/**
 * A checkpoint. Programs are never changed in place, only replaced, so copies share them; they are most
 * of the state by size. Everything else is cloned.
 */
export function cloneState(s: KernelState): KernelState {
  const programs = new Map([...s.threads.values()].map((t) => [t.tid, t.program]));
  const threads = new Map([...s.threads].map(([tid, t]) => [tid, { ...t, program: [] as readonly Instr[] }]));
  const copy = structuredClone({ ...s, threads });
  for (const t of copy.threads.values()) t.program = programs.get(t.tid)!;
  return copy;
}

function replay(state: KernelState, journal: JournalEntry[], target: number): Kernel {
  const rec = new Recorder();
  rec.enabled = false;
  const k = new Kernel(state, rec);
  let j = 0;
  const applyDue = () => {
    while (j < journal.length && journal[j].step <= k.s.step) {
      k.s.now = Math.max(k.s.now, journal[j].time);
      k.dispatch(structuredClone(journal[j].command));
      j++;
    }
  };
  applyDue();
  while (k.s.step < target) {
    if (!k.step()) break;
    applyDue();
  }
  return k;
}

/**
 * FNV-1a over a canonical serialisation: equal fingerprints mean equal machines. The event heap is
 * left out because it may still hold cancelled entries; `pending` lists the events that matter.
 */
export function fingerprint(s: KernelState): string {
  const text = JSON.stringify(s, (key, v: unknown) =>
    key === 'heap' ? undefined : v instanceof Map ? [...v.entries()] : v,
  );
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}
