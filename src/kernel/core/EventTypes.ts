import type { Pid, Tid, Time } from './types';

/** Events that sit in the priority queue and drive the simulation forward. */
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

/**
 * Deterministic ordering of simultaneous events (lower runs first).
 *
 * The consequences worth remembering:
 *  - a burst that finishes exactly at its quantum boundary counts as finished, not preempted;
 *  - an I/O completion or an arrival at time t enters the ready queue BEFORE a process whose
 *    quantum expires at t (the convention used by most textbooks and GATE solutions);
 *  - the scheduler runs only after every other event at t, so it sees all eligible threads.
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
  /** Insertion sequence: the final tie-breaker, which makes the order total. */
  seq: number;
  type: SimEventType;
  pid?: Pid;
  tid?: Tid;
  /** CPU id, device name or request id, depending on the type. */
  resource?: string | number;
  payload?: Record<string, unknown>;
  /** Housekeeping events (sampling, aging) do not keep a headless run alive. */
  background?: boolean;
}

/** What the kernel reports about itself: the observable event log. */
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
  /** Position in the log; strictly increasing. */
  seq: number;
  /** Number of queue events processed when this was emitted; used to seek the time-travel debugger. */
  step: number;
  time: Time;
  type: LogType;
  pid?: Pid;
  tid?: Tid;
  resource?: string | number;
  message: string;
  /** The runtime values behind the event. The explanation engine reads these and nothing else. */
  data?: Record<string, unknown>;
}

/** High-volume entries that the 'essential' trace level leaves out. */
export const VERBOSE_LOG_TYPES: ReadonlySet<LogType> = new Set<LogType>([
  'TLB_HIT',
  'TLB_MISS',
  'PAGE_REQUESTED',
  'CPU_BURST_COMPLETE',
  'CONTEXT_SWITCH_COMPLETED',
  'INTERRUPT_RAISED',
]);
