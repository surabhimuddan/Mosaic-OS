import { levelQuantum } from './MultilevelQueue';
import type { SchedulerPolicy } from './Scheduler';

// Start at level 0 and drop one level after using up the whole slice, even over
// several visits. The optional boost moves everyone back to 0.
export const MLFQ: SchedulerPolicy = {
  id: 'mlfq',
  name: 'Multilevel Feedback Queue',
  short: 'MLFQ',
  preemptive: true,
  usesQuantum: true,
  criterion: 'feedback level, then FIFO order within the level',
  key: (c) => [c.level, c.readyOrder],
  beats: (a, b) => a.level < b.level,
  quantum: levelQuantum,
  describe: (c) => `level ${c.level}`,
};
