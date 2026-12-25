import type { SchedulerPolicy } from './Scheduler';

export const FCFS: SchedulerPolicy = {
  id: 'fcfs',
  name: 'First Come First Served',
  short: 'FCFS',
  preemptive: false,
  usesQuantum: false,
  criterion: 'order of entry into the ready queue',
  key: (c) => [c.readyOrder],
  describe: (c) => `waiting ${c.waited} ms`,
};
