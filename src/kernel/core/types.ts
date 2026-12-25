import type { EventQueueState } from './EventQueue';
import type { RngState } from './RandomGenerator';
import type { SystemConfig } from './SystemConfig';
import type { FsState } from '../filesystem/VirtualFileSystem';
import type { MutexState } from '../synchronization/Mutex';
import type { SemaphoreState } from '../synchronization/Semaphore';
import type { FrameMeta } from '../memory/ReplacementPolicy';

export type Pid = number;
export type Tid = number;
/** Virtual milliseconds. Always an integer, so sums of intervals are exact. */
export type Time = number;

export type ProcessState =
  | 'NEW'
  | 'READY'
  | 'RUNNING'
  | 'WAITING'
  | 'SUSPENDED_READY'
  | 'SUSPENDED_WAITING'
  | 'TERMINATED';

/**
 * The instruction set of the simulated CPU. Programs are data, never code: there is no path from
 * user input to JavaScript evaluation. There are deliberately no jumps, so every program is finite.
 */
export type Instr =
  | { op: 'COMPUTE'; ms: number }
  | { op: 'MEM'; addr: number; write?: boolean }
  | { op: 'IO'; ms: number; device?: 'io' | 'printer' }
  | { op: 'DISK'; cylinder: number; write?: boolean }
  | { op: 'SLEEP'; ms: number }
  | { op: 'READ_SHARED'; name: string; reg: string }
  | { op: 'WRITE_SHARED'; name: string; reg: string }
  | { op: 'ADD'; reg: string; value: number }
  | { op: 'ACQUIRE'; name: string }
  | { op: 'RELEASE'; name: string }
  | { op: 'WAIT'; name: string }
  | { op: 'SIGNAL'; name: string }
  | { op: 'ALLOCATE'; pages: number }
  | { op: 'FREE'; pages: number }
  | { op: 'FORK'; name?: string; child?: Instr[] }
  | { op: 'EXEC'; name: string; program: Instr[] }
  | { op: 'WAIT_CHILD' }
  | { op: 'SEND'; channel: string; data: string; nonblocking?: boolean }
  | { op: 'RECV'; channel: string; nonblocking?: boolean }
  | { op: 'OPEN'; path: string; create?: boolean }
  | { op: 'READ' }
  | { op: 'WRITE'; content: string }
  | { op: 'CLOSE' }
  | { op: 'YIELD' }
  | { op: 'WAIT_INPUT' }
  | { op: 'EXIT'; code?: number };

export type WaitReason =
  | 'io'
  | 'printer'
  | 'disk'
  | 'sleep'
  | 'page-fault'
  | 'free-frame'
  | 'mutex'
  | 'semaphore'
  | 'child'
  | 'send'
  | 'receive'
  | 'input';

export interface WaitInfo {
  reason: WaitReason;
  /** Mutex, semaphore, channel, page or device being waited for. */
  target?: string | number;
  since: Time;
}

/** Thread control block: the schedulable entity. Every process has at least a main thread. */
export interface Thread {
  tid: Tid;
  pid: Pid;
  name: string;
  state: ProcessState;
  program: Instr[];
  /** Simulated program counter: an index into `program`. */
  pc: number;
  regs: Record<string, number | string>;
  /** CPU time still needed by the current instruction; null until it is first fetched. */
  remaining: number | null;
  /** Cost of the instructions after the current one, up to the next blocking instruction. */
  burstTail: number;
  wait: WaitInfo | null;
  /** Outstanding disk requests this thread is blocked on. */
  pendingIo: number;
  /** Input events delivered before the thread reached WAIT_INPUT. */
  pendingInput: number;
  /** Set while a memory reference waits for its page, so the retry is not counted twice. */
  faulting: boolean;

  /** FIFO ticket: position in the ready queue. */
  readyOrder: number;
  /** When the current state interval began; accumulators are settled from here. */
  stateSince: Time;
  /** Length of the ready-queue stay that preceded the current dispatch (aging credit). */
  lastWait: Time;
  /** Level in a multilevel queue. */
  level: number;
  /** CPU time consumed against the current quantum allotment. */
  sliceUsed: number;

  readyTime: number;
  blockedTime: number;
  suspendedTime: number;
  cpuTime: number;
  /** Longest single uninterrupted stay in the ready queue. */
  maxReadyStretch: number;
  contextSwitches: number;
  preemptions: number;
  firstRun: Time | null;
  finishedAt: Time | null;
}

export interface OpenFile {
  fd: number;
  inode: number;
  path: string;
}

/** Process control block: resources and identity, shared by the process's threads. */
export interface Process {
  pid: Pid;
  ppid: Pid;
  name: string;
  /** app processes are created by desktop windows, system processes at boot. */
  kind: 'user' | 'app' | 'system';
  priority: number;
  /** Fixed queue for the multilevel queue policy. */
  queueClass: number;
  threads: Tid[];
  children: Pid[];
  createdAt: Time;
  arrival: Time;
  completedAt: Time | null;
  admitted: boolean;
  exitCode: number | null;
  terminationReason: string | null;
  /** True once the parent collected the exit status; false means zombie. */
  reaped: boolean;
  pages: number;
  peakPages: number;
  openFiles: OpenFile[];
  nextFd: number;
  /** Total CPU demand of the original program, for reporting. */
  burstTotal: number;
  memoryRefs: number;
  pageFaults: number;
}

export interface Cpu {
  id: number;
  phase: 'idle' | 'switch' | 'run';
  mode: 'user' | 'kernel';
  tid: Tid | null;
  lastTid: Tid | null;
  /** Start of the interval not yet added to busy/idle/switching. */
  since: Time;
  /** Start of the open Gantt segment. */
  segmentStart: Time;
  /** Log sequence number of the dispatch decision, linking a Gantt bar to its explanation. */
  decision: number | null;
  burstEvent: number | null;
  quantumEvent: number | null;
  switchEvent: number | null;
  busy: number;
  idle: number;
  switching: number;
}

export interface PageTableEntry {
  present: boolean;
  frame: number | null;
  dirty: boolean;
  referenced: boolean;
  /** Backing store slot. */
  slot: number;
}

export interface Frame extends FrameMeta {
  pid: Pid | null;
  page: number | null;
  dirty: boolean;
  /** Frame belongs to the kernel and is never replaced. */
  kernel: boolean;
  /** Page-in or write-back in flight. */
  busy: boolean;
  /** Protected until this thread retries its faulting reference; prevents livelock. */
  pinnedBy: Tid | null;
}

export interface TlbEntry {
  pid: Pid;
  page: number;
  frame: number;
  lastUsed: number;
  loadedAt: number;
}

export interface PageLoad {
  frame: number;
  pid: Pid;
  page: number;
  waiters: Tid[];
  stage: 'write-back' | 'page-in';
}

export interface MemoryState {
  frames: Frame[];
  tables: Map<Pid, PageTableEntry[]>;
  tlb: TlbEntry[];
  loads: PageLoad[];
  /** Threads that faulted while every frame was pinned or busy. */
  frameWaiters: { tid: Tid; page: number }[];
  clockHand: number;
  useCounter: number;
  freeSlots: number[];
  nextSlot: number;
  lastEviction: { page: number; pid: Pid; frame: number; time: Time } | null;
}

export interface DiskRequest {
  id: number;
  cylinder: number;
  write: boolean;
  purpose: 'thread' | 'page-in' | 'page-out' | 'file' | 'flush';
  pid: Pid | null;
  tid: Tid | null;
  submittedAt: Time;
  /** Frame for paging requests. */
  frame?: number;
  label: string;
}

export interface DiskState {
  head: number;
  direction: 1 | -1;
  queue: DiskRequest[];
  current: (DiskRequest & { startedAt: Time; finishAt: Time; from: number }) | null;
  dispatchPending: boolean;
  nextId: number;
  busy: number;
  served: number;
  headMovement: number;
  totalWait: number;
}

export interface Channel {
  name: string;
  capacity: number;
  buffer: { from: Pid; data: string }[];
  senders: { tid: Tid; data: string }[];
  receivers: Tid[];
  sent: number;
}

export interface Counters {
  contextSwitches: number;
  preemptions: number;
  schedulerRuns: number;
  memoryRefs: number;
  pageFaults: number;
  dirtyEvictions: number;
  evictions: number;
  tlbHits: number;
  tlbMisses: number;
  /** Simulated nanoseconds spent translating and accessing memory. */
  accessNs: number;
  syscalls: number;
  interrupts: number;
  ioRequests: number;
  lockContentions: number;
  deadlocks: number;
  messages: number;
  created: number;
  completed: number;
  instructions: number;
}

/** The complete machine. Everything the simulation depends on is here, and only here. */
export interface KernelState {
  now: Time;
  /** Queue events processed since boot. */
  step: number;
  config: SystemConfig;
  rng: RngState;
  queue: EventQueueState;
  processes: Map<Pid, Process>;
  threads: Map<Tid, Thread>;
  nextPid: Pid;
  nextTid: Tid;
  nextReadyOrder: number;
  logSeq: number;
  ready: Tid[];
  cpus: Cpu[];
  schedulePending: boolean;
  agingPending: boolean;
  boostPending: boolean;
  memory: MemoryState;
  disk: DiskState;
  printer: { queue: { tid: Tid; ms: number }[]; current: Tid | null; event: number | null };
  mutexes: Map<string, MutexState>;
  semaphores: Map<string, SemaphoreState>;
  shared: Map<string, number>;
  channels: Map<string, Channel>;
  fs: FsState;
  counters: Counters;
  /** Aggregates of processes already removed from the table, so totals survive cleanup. */
  sameTime: { time: Time; count: number };
}
