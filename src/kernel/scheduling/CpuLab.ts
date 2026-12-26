import { Kernel } from '../core/Kernel';
import type { LogEvent } from '../core/EventTypes';
import type { SystemConfig } from '../core/SystemConfig';
import type { Instr } from '../core/types';
import {
  processMetrics,
  systemMetrics,
  type ProcessMetrics,
  type SystemMetrics,
} from '../metrics/MetricsCollector';
import { Recorder, type GanttSegment } from '../metrics/Timeline';

/** One row of a textbook scheduling problem. `bursts` alternates CPU, I/O, CPU, ... */
export interface JobSpec {
  name: string;
  arrival: number;
  bursts: number[];
  priority?: number;
  queueClass?: number;
}

export interface CpuRunResult {
  gantt: GanttSegment[];
  processes: ProcessMetrics[];
  system: SystemMetrics;
  log: LogEvent[];
  /** Order of first dispatches and re-dispatches, e.g. ['P1', 'P2', 'P1']. */
  order: string[];
  config: SystemConfig;
}

export function jobProgram(bursts: number[]): Instr[] {
  return bursts.map((ms, i) => (i % 2 === 0 ? { op: 'COMPUTE', ms } : { op: 'IO', ms }) as Instr);
}

export function validateJobs(jobs: JobSpec[]): void {
  if (!jobs.length) throw new Error('Add at least one process');
  if (jobs.length > 60) throw new Error('At most 60 processes');
  for (const j of jobs) {
    if (!Number.isInteger(j.arrival) || j.arrival < 0)
      throw new Error(`${j.name}: arrival must be a non-negative integer`);
    if (!j.bursts.length || j.bursts.length % 2 === 0)
      throw new Error(`${j.name}: bursts must alternate CPU, I/O, …, CPU (an odd count)`);
    if (j.bursts.some((b) => !Number.isInteger(b) || b < 1 || b > 10000))
      throw new Error(`${j.name}: every burst must be an integer from 1 to 10000`);
  }
}

/** Enough for thousands of context switches, and still computed and drawn without a pause. */
export const INTERACTIVE_EVENTS = 20_000;

/**
 * Solve a scheduling problem by running it on the real kernel, headless. Overheads default to zero so
 * results match hand calculations.
 */
export function runCpuLab(
  jobs: JobSpec[],
  config: Partial<SystemConfig> = {},
  /** The interface runs this while someone types, so it asks for far less than an experiment may need. */
  maxEvents = 1_000_000,
): CpuRunResult {
  validateJobs(jobs);
  const k = new Kernel(
    { syscallCost: 0, contextSwitchCost: 0, ...config },
    new Recorder({ log: 20000, gantt: 20000 }),
  );
  for (const j of jobs) {
    const r = k.dispatch({
      type: 'spawn',
      spec: {
        name: j.name,
        arrival: j.arrival,
        program: jobProgram(j.bursts),
        priority: j.priority ?? 0,
        queueClass: j.queueClass ?? 0,
      },
    });
    if (!r.ok) throw new Error(r.error);
  }
  try {
    k.run({ maxEvents });
  } catch {
    throw new Error(
      `This schedule has more than ${maxEvents.toLocaleString('en')} events. Use shorter bursts or a longer quantum`,
    );
  }
  const processes = processMetrics(k.s);
  const gantt = k.rec.gantt.items.filter((g) => g.kind !== 'idle' || g.start < k.s.now);
  return {
    gantt,
    processes,
    system: systemMetrics(k.s, processes),
    log: k.rec.log.items,
    order: k.rec.log.items.filter((e) => e.type === 'PROCESS_DISPATCHED').map((e) => k.proc(e.pid!).name),
    config: k.s.config,
  };
}

/** Parse "5" or "3 io4 2" or "3,4,2" into alternating CPU and I/O bursts. */
export function parseBursts(text: string): number[] {
  const parts = text
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  return parts.map((p, i) => {
    const m = /^(cpu|io)?(\d+)$/i.exec(p);
    if (!m) throw new Error(`"${p}" is not a burst length`);
    if (m[1] && (m[1].toLowerCase() === 'io') !== (i % 2 === 1))
      throw new Error('bursts must alternate CPU and I/O, starting with CPU');
    return Number(m[2]);
  });
}
