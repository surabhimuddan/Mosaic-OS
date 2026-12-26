import type { SchedulerId, SystemConfig } from '../core/SystemConfig';
import type { Pid, Tid, Time } from '../core/types';

export interface Candidate {
  tid: Tid;
  pid: Pid;
  name: string;
  arrival: Time;
  readyOrder: number;
  // a real OS would have to estimate this
  remaining: number;
  priority: number;
  // ms in the ready queue this time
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
  preemptive: boolean;
  usesQuantum: boolean;
  // smaller wins, compared element by element
  key(c: Candidate, ctx: PolicyContext): number[];
  // only for preemptive policies, ties keep the cpu
  beats?(ready: Candidate, running: Candidate, ctx: PolicyContext): boolean;
  // null = no limit
  quantum?(level: number, ctx: PolicyContext): number | null;
  // what was compared, for explain()
  criterion: string;
  describe(c: Candidate, ctx: PolicyContext): string;
}

export function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

export function selectNext(
  policy: SchedulerPolicy,
  ready: Candidate[],
  ctx: PolicyContext,
): Candidate {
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

// smaller = more important, whatever the setting says
export function priorityRank(priority: number, ctx: PolicyContext): number {
  return ctx.config.priorityOrder === 'lower' ? priority : -priority;
}
