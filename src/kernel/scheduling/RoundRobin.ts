import type { SchedulerPolicy } from './Scheduler';

export const RoundRobin: SchedulerPolicy = {
  id: 'rr',
  name: 'Round Robin',
  short: 'RR',
  preemptive: false, // only the timer preempts, arrivals never do
  usesQuantum: true,
  criterion: 'position in the circular ready queue',
  key: (c) => [c.readyOrder],
  quantum: (_level, ctx) => ctx.config.quantum,
  describe: (c) => `waiting ${c.waited} ms, ${c.remaining} ms of burst left`,
};
