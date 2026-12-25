import { levelQuantum } from './MultilevelQueue';
import type { SchedulerPolicy } from './Scheduler';

/**
 * Multilevel feedback queue. New threads start at level 0. Using a level's whole allotment, even
 * spread over several visits, demotes the thread; an optional periodic boost returns everyone to 0.
 */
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
