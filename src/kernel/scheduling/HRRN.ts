import type { Candidate, SchedulerPolicy } from './Scheduler';

/** Response ratio = (waiting + service) / service. */
export const responseRatio = (c: Candidate): number =>
  c.remaining > 0 ? (c.waited + c.remaining) / c.remaining : Infinity;

export const HRRN: SchedulerPolicy = {
  id: 'hrrn',
  name: 'Highest Response Ratio Next',
  short: 'HRRN',
  preemptive: false,
  usesQuantum: false,
  criterion: 'response ratio (waiting + burst) / burst',
  key: (c) => [-responseRatio(c), c.arrival, c.tid],
  describe: (c) =>
    `(${c.waited} + ${c.remaining}) / ${c.remaining} = ${Number.isFinite(responseRatio(c)) ? responseRatio(c).toFixed(2) : '∞'}`,
};
