import type { PolicyContext, SchedulerPolicy } from './Scheduler';

export function levelQuantum(level: number, ctx: PolicyContext): number | null {
  const q = ctx.config.levelQuanta;
  const slice = q[Math.min(level, q.length - 1)];
  return slice > 0 ? slice : null;
}

/** Fixed queues: a process stays in its class for life; a higher class always preempts a lower one. */
export const MultilevelQueue: SchedulerPolicy = {
  id: 'mlq',
  name: 'Multilevel Queue',
  short: 'MLQ',
  preemptive: true,
  usesQuantum: true,
  criterion: 'queue class, then FIFO order within the class',
  key: (c) => [c.queueClass, c.readyOrder],
  beats: (a, b) => a.queueClass < b.queueClass,
  quantum: levelQuantum,
  describe: (c) => `queue ${c.queueClass}`,
};
