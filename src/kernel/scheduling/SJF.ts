import type { SchedulerPolicy } from './Scheduler';

// ties: earlier arrival, then lower thread id
export const SJF: SchedulerPolicy = {
  id: 'sjf',
  name: 'Shortest Job First',
  short: 'SJF',
  preemptive: false,
  usesQuantum: false,
  criterion: 'length of the next CPU burst',
  key: (c) => [c.remaining, c.arrival, c.tid],
  describe: (c) => `next burst ${c.remaining} ms`,
};
