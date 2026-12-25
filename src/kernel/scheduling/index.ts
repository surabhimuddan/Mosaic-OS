import type { SchedulerId } from '../core/SystemConfig';
import { FCFS } from './FCFS';
import { HRRN } from './HRRN';
import { MLFQ } from './MLFQ';
import { MultilevelQueue } from './MultilevelQueue';
import { Priority, PriorityAging, PriorityPreemptive } from './Priority';
import { RoundRobin } from './RoundRobin';
import type { SchedulerPolicy } from './Scheduler';
import { SJF } from './SJF';
import { SRTF } from './SRTF';

export const POLICIES: Record<SchedulerId, SchedulerPolicy> = {
  fcfs: FCFS,
  sjf: SJF,
  srtf: SRTF,
  rr: RoundRobin,
  priority: Priority,
  'priority-preemptive': PriorityPreemptive,
  'priority-aging': PriorityAging,
  hrrn: HRRN,
  mlq: MultilevelQueue,
  mlfq: MLFQ,
};
