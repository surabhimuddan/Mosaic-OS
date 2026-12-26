import type { SchedulerPolicy } from './Scheduler';

// a tie doesn't preempt
export const SRTF: SchedulerPolicy = {
  id: 'srtf',
  name: 'Shortest Remaining Time First',
  short: 'SRTF',
  preemptive: true,
  usesQuantum: false,
  criterion: 'remaining CPU burst',
  key: (c) => [c.remaining, c.arrival, c.tid],
  beats: (a, b) => a.remaining < b.remaining,
  describe: (c) => `${c.remaining} ms remaining`,
};
