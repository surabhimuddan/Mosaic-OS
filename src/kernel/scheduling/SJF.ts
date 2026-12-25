import type { SchedulerPolicy } from './Scheduler';

/** Non-preemptive. Ties go to the earlier arrival, then the lower thread id. */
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
