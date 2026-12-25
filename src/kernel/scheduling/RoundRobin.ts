import type { SchedulerPolicy } from './Scheduler';

export const RoundRobin: SchedulerPolicy = {
  id: 'rr',
  name: 'Round Robin',
  short: 'RR',
  preemptive: false, // only the quantum timer preempts; an arrival never does
  usesQuantum: true,
  criterion: 'position in the circular ready queue',
  key: (c) => [c.readyOrder],
  quantum: (_level, ctx) => ctx.config.quantum,
  describe: (c) => `waiting ${c.waited} ms, ${c.remaining} ms of burst left`,
};
