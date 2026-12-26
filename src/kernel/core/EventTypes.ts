import type { Pid, Tid, Time } from './types';

export type SimEventType =
  | 'CPU_BURST_COMPLETE'
  | 'IO_COMPLETED'
  | 'DISK_COMPLETED'
  | 'PROCESS_ARRIVAL'
  | 'TIME_QUANTUM_EXPIRED'
  | 'CONTEXT_SWITCH_COMPLETED'
  | 'DISK_DISPATCH'
  | 'SCHEDULER_INVOKED'
  | 'AGING_TICK'
  | 'PRIORITY_BOOST'
  | 'METRICS_SAMPLED';

/*
 * Order of events at the same instant, lower first:
 * - a burst that ends exactly at its quantum is finished, not preempted
 * - arrivals and finished I/O enter the ready queue before a process whose quantum expires
 *   (same as most textbooks and GATE solutions)
 * - the scheduler runs last, so it sees every ready thread
 */
export const EVENT_PRIORITY: Record<SimEventType, number> = {
  CPU_BURST_COMPLETE: 0,
  IO_COMPLETED: 1,
  DISK_COMPLETED: 1,
  PROCESS_ARRIVAL: 2,
  TIME_QUANTUM_EXPIRED: 3,
  CONTEXT_SWITCH_COMPLETED: 4,
  AGING_TICK: 5,
  PRIORITY_BOOST: 5,
  DISK_DISPATCH: 7,
  SCHEDULER_INVOKED: 8,
  METRICS_SAMPLED: 9,
};

export interface SimEvent {
  id: number;
  time: Time;
  priority: number;
  // tie-breaker
  seq: number;
  type: SimEventType;
  pid?: Pid;
  tid?: Tid;
  // cpu id, device name or request id
  resource?: string | number;
  payload?: Record<string, unknown>;
  // sampling and aging don't keep a run alive
  background?: boolean;
}

export type LogType =
  | 'BOOT'
  | 'PROCESS_CREATED'
  | 'PROCESS_ADMITTED'
  | 'PROCESS_READY'
  | 'PROCESS_DISPATCHED'
  | 'PROCESS_PREEMPTED'
  | 'PROCESS_BLOCKED'
  | 'PROCESS_SUSPENDED'
  | 'PROCESS_RESUMED'
  | 'PROCESS_TERMINATED'
  | 'THREAD_CREATED'
  | 'THREAD_EXITED'
  | 'CPU_BURST_COMPLETE'
  | 'TIME_QUANTUM_EXPIRED'
  | 'CPU_IDLE'
  | 'CONTEXT_SWITCH_STARTED'
  | 'CONTEXT_SWITCH_COMPLETED'
  | 'PRIORITY_CHANGED'
  | 'QUEUE_LEVEL_CHANGED'
  | 'MEMORY_ALLOCATED'
  | 'MEMORY_RELEASED'
  | 'PAGE_REQUESTED'
  | 'PAGE_FAULT'
  | 'PAGE_LOADED'
  | 'PAGE_EVICTED'
  | 'PAGE_WRITEBACK'
  | 'TLB_HIT'
  | 'TLB_MISS'
  | 'SEGMENTATION_FAULT'
  | 'IO_REQUESTED'
  | 'IO_STARTED'
  | 'IO_COMPLETED'
  | 'INTERRUPT_RAISED'
  | 'INTERRUPT_HANDLED'
  | 'LOCK_REQUESTED'
  | 'LOCK_ACQUIRED'
  | 'LOCK_RELEASED'
  | 'SEMAPHORE_WAIT'
  | 'SEMAPHORE_SIGNAL'
  | 'SHARED_READ'
  | 'SHARED_WRITE'
  | 'MESSAGE_SENT'
  | 'MESSAGE_RECEIVED'
  | 'DEADLOCK_DETECTED'
  | 'DEADLOCK_RESOLVED'
  | 'RESOURCE_RELEASED'
  | 'SYSTEM_CALL'
  | 'FILE_OPENED'
  | 'FILE_READ'
  | 'FILE_WRITTEN'
  | 'FILE_CLOSED'
  | 'FILE_SYSTEM'
  | 'CONFIG_CHANGED'
  | 'SYSTEM_ERROR';

export interface LogEvent {
  seq: number;
  // queue events processed so far, used for seeking
  step: number;
  time: Time;
  type: LogType;
  pid?: Pid;
  tid?: Tid;
  resource?: string | number;
  message: string;
  // the values behind the decision, used by explain()
  data?: Record<string, unknown>;
}

// left out at the 'essential' trace level
export const VERBOSE_LOG_TYPES: ReadonlySet<LogType> = new Set<LogType>([
  'TLB_HIT',
  'TLB_MISS',
  'PAGE_REQUESTED',
  'CPU_BURST_COMPLETE',
  'CONTEXT_SWITCH_COMPLETED',
  'INTERRUPT_RAISED',
]);
