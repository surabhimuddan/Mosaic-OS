import type { LogEvent } from '../core/EventTypes';
import type { Pid, Tid, Time } from '../core/types';

export interface GanttSegment {
  cpu: number;
  kind: 'run' | 'idle' | 'switch';
  pid: Pid | null;
  tid: Tid | null;
  name: string;
  start: Time;
  end: Time;
  /** Step at which the segment closed, so a historical view can hide the future. */
  step: number;
  /** Log sequence of the dispatch decision that opened it. */
  decision: number | null;
  /** Why the segment ended. */
  stop: string;
  /** Burst left when it ended. */
  remaining: number | null;
}

export interface MetricsSample {
  time: Time;
  step: number;
  /** Productive share of CPU time since the previous sample, 0..1, averaged over cores. */
  cpu: number;
  switching: number;
  ready: number;
  running: number;
  waiting: number;
  suspended: number;
  framesUsed: number;
  pageFaults: number;
  memoryRefs: number;
  diskBusy: number;
  diskQueue: number;
  contextSwitches: number;
  tlbHits: number;
  tlbLookups: number;
}

/** Fixed-capacity buffer: keeps the newest `capacity` items and counts what it dropped. */
export class Ring<T> {
  items: T[] = [];
  dropped = 0;
  constructor(readonly capacity: number) {}
  push(x: T): void {
    this.items.push(x);
    // Trim in chunks so the amortised cost of a push stays O(1).
    if (this.items.length >= this.capacity * 1.25) {
      const cut = this.items.length - this.capacity;
      this.items.splice(0, cut);
      this.dropped += cut;
    }
  }
}

/**
 * Everything the kernel reports but never reads back. Keeping it out of KernelState is what makes
 * snapshots small and lets a replay run with recording switched off.
 */
export class Recorder {
  log: Ring<LogEvent>;
  gantt: Ring<GanttSegment>;
  samples: Ring<MetricsSample>;
  enabled = true;
  constructor(limits: { log?: number; gantt?: number; samples?: number } = {}) {
    this.log = new Ring(limits.log ?? 4000);
    this.gantt = new Ring(limits.gantt ?? 4000);
    this.samples = new Ring(limits.samples ?? 1200);
  }
}
