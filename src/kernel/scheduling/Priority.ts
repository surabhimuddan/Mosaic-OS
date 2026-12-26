import {
  priorityRank,
  type Candidate,
  type PolicyContext,
  type SchedulerPolicy,
} from './Scheduler';

export const Priority: SchedulerPolicy = {
  id: 'priority',
  name: 'Priority (non-preemptive)',
  short: 'PRIO',
  preemptive: false,
  usesQuantum: false,
  criterion: 'static priority',
  key: (c, ctx) => [priorityRank(c.priority, ctx), c.arrival, c.tid],
  describe: (c) => `priority ${c.priority}`,
};

export const PriorityPreemptive: SchedulerPolicy = {
  ...Priority,
  id: 'priority-preemptive',
  name: 'Priority (preemptive)',
  short: 'PRIO-P',
  preemptive: true,
  beats: (a, b, ctx) =>
    priorityRank(a.priority, ctx) < priorityRank(b.priority, ctx),
};

export function agedRank(c: Candidate, ctx: PolicyContext): number {
  return (
    priorityRank(c.priority, ctx) -
    Math.floor(c.waited / ctx.config.agingInterval)
  );
}

// The credit from waiting is kept until the thread leaves the cpu, otherwise it
// would be preempted again right away.
export const PriorityAging: SchedulerPolicy = {
  id: 'priority-aging',
  name: 'Priority with aging',
  short: 'AGING',
  preemptive: true,
  usesQuantum: false,
  criterion: 'priority after aging',
  key: (c, ctx) => [agedRank(c, ctx), c.arrival, c.tid],
  beats: (a, b, ctx) => agedRank(a, ctx) < agedRank(b, ctx),
  describe: (c, ctx) => {
    const boost = Math.floor(c.waited / ctx.config.agingInterval);
    return `priority ${c.priority}${boost ? ` improved by ${boost} after waiting ${c.waited} ms` : ''}`;
  },
};
