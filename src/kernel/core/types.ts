import type { EventQueueState } from './EventQueue';
import type { RngState } from './RandomGenerator';
import type { SystemConfig } from './SystemConfig';
import type { FsState } from '../filesystem/VirtualFileSystem';
import type { MutexState } from '../synchronization/Mutex';
import type { SemaphoreState } from '../synchronization/Semaphore';
import type { FrameMeta } from '../memory/ReplacementPolicy';

export type Pid = number;
export type Tid = number;
// virtual ms, always an integer
export type Time = number;

export type ProcessState =
  | 'NEW'
  | 'READY'
  | 'RUNNING'
  | 'WAITING'
  | 'SUSPENDED_READY'
  | 'SUSPENDED_WAITING'
  | 'TERMINATED';

// no jumps, so every program ends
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
  // mutex, semaphore, channel, page or device
  target?: string | number;
  since: Time;
}

export interface Thread {
  tid: Tid;
  pid: Pid;
  name: string;
  state: ProcessState;
  program: readonly Instr[];
  // index into program
  pc: number;
  regs: Record<string, number | string>;
  // cpu ms left, null until fetched
  remaining: number | null;
  // cost of what follows, up to the next blocking instruction
  burstTail: number;
  wait: WaitInfo | null;
  pendingIo: number;
  // input that arrived before WAIT_INPUT
  pendingInput: number;
  // so the retry isn't counted twice
  faulting: boolean;

  // position in the ready queue
  readyOrder: number;
  stateSince: Time;
  // length of the last wait, for aging
  lastWait: Time;
  level: number;
  // ms used of the current quantum
  sliceUsed: number;

  readyTime: number;
  blockedTime: number;
  suspendedTime: number;
  cpuTime: number;
  // longest single wait in the ready queue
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

export interface Process {
  pid: Pid;
  ppid: Pid;
  name: string;
  // app = opened by a window, system = started at boot
  kind: 'user' | 'app' | 'system';
  priority: number;
  queueClass: number;
  threads: Tid[];
  children: Pid[];
  createdAt: Time;
  arrival: Time;
  completedAt: Time | null;
  admitted: boolean;
  exitCode: number | null;
  terminationReason: string | null;
  // false = zombie
  reaped: boolean;
  pages: number;
  peakPages: number;
  openFiles: OpenFile[];
  nextFd: number;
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
  // start of the interval that is not counted yet
  since: Time;
  // start of the open gantt bar
  segmentStart: Time;
  // log entry of the dispatch, links a bar to its explanation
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
  // slot in the backing store
  slot: number;
}

export interface Frame extends FrameMeta {
  pid: Pid | null;
  page: number | null;
  dirty: boolean;
  // never replaced
  kernel: boolean;
  // page-in or write-back running
  busy: boolean;
  // pinned until this thread retries, otherwise two processes can keep stealing
  // each other's page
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
  // faulted while every frame was pinned or busy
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
  frame?: number;
  label: string;
}

export interface DiskState {
  head: number;
  direction: 1 | -1;
  queue: DiskRequest[];
  current:
    (DiskRequest & { startedAt: Time; finishAt: Time; from: number }) | null;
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
  // simulated ns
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

export interface KernelState {
  now: Time;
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
  printer: {
    queue: { tid: Tid; ms: number }[];
    current: Tid | null;
    event: number | null;
  };
  mutexes: Map<string, MutexState>;
  semaphores: Map<string, SemaphoreState>;
  shared: Map<string, number>;
  channels: Map<string, Channel>;
  fs: FsState;
  counters: Counters;
  // totals of processes that were already removed
  sameTime: { time: Time; count: number };
}
