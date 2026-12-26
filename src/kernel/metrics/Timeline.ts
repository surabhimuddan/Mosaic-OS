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
  // step at which the segment closed, so time travel can hide later ones
  step: number;
  // log entry of the dispatch
  decision: number | null;
  stop: string;
  // cpu ms left at the end
  remaining: number | null;
}

export interface MetricsSample {
  time: Time;
  step: number;
  // share of cpu time since the last sample, 0..1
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

// keeps the newest `capacity` items and counts the dropped ones
export class Ring<T> {
  items: T[] = [];
  dropped = 0;
  constructor(readonly capacity: number) {}
  push(x: T): void {
    this.items.push(x);
    // trim in chunks, otherwise every push would be O(n)
    if (this.items.length >= this.capacity * 1.25) {
      const cut = this.items.length - this.capacity;
      this.items.splice(0, cut);
      this.dropped += cut;
    }
  }
}

// Output only, the kernel never reads it. Not part of KernelState so snapshots
// stay small.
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
