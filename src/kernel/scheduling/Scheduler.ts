import type { SchedulerId, SystemConfig } from '../core/SystemConfig';
import type { Pid, Tid, Time } from '../core/types';

/** What a policy may know about an eligible (or running) thread. */
export interface Candidate {
  tid: Tid;
  pid: Pid;
  name: string;
  arrival: Time;
  readyOrder: number;
  /** CPU time left in the current burst. The simulator knows it exactly; a real OS must estimate it. */
  remaining: number;
  priority: number;
  /** Time spent in the current stay in the ready queue. */
  waited: number;
  level: number;
  queueClass: number;
}

export interface PolicyContext {
  now: Time;
  config: SystemConfig;
}

export interface SchedulerPolicy {
  id: SchedulerId;
  name: string;
  short: string;
  /** Can a newly ready thread take the CPU from a running one? */
  preemptive: boolean;
  usesQuantum: boolean;
  /** Smaller is better, compared element by element. This single ordering defines the policy. */
  key(c: Candidate, ctx: PolicyContext): number[];
  /** Does `ready` displace `running`? Only consulted for preemptive policies. Ties keep the CPU. */
  beats?(ready: Candidate, running: Candidate, ctx: PolicyContext): boolean;
  /** Full time slice for a thread at this level; null means run until it blocks or exits. */
  quantum?(level: number, ctx: PolicyContext): number | null;
  /** The quantity being compared, for explanations. */
  criterion: string;
  describe(c: Candidate, ctx: PolicyContext): string;
}

export function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

export function selectNext(policy: SchedulerPolicy, ready: Candidate[], ctx: PolicyContext): Candidate {
  let best = ready[0];
  let bestKey = policy.key(best, ctx);
  for (let i = 1; i < ready.length; i++) {
    const k = policy.key(ready[i], ctx);
    if (compareKeys(k, bestKey) < 0) {
      best = ready[i];
      bestKey = k;
    }
  }
  return best;
}

/** Normalise priority so that smaller always means more important. */
export function priorityRank(priority: number, ctx: PolicyContext): number {
  return ctx.config.priorityOrder === 'lower' ? priority : -priority;
}
