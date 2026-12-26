import { z } from 'zod';

// The site's security policy forbids generating code from text, so Zod must not try to.
z.config({ jitless: true });

export const SCHEDULERS = [
  'fcfs',
  'sjf',
  'srtf',
  'rr',
  'priority',
  'priority-preemptive',
  'priority-aging',
  'hrrn',
  'mlq',
  'mlfq',
] as const;
export type SchedulerId = (typeof SCHEDULERS)[number];

export const REPLACEMENT_POLICIES = [
  'fifo',
  'lru',
  'optimal',
  'second-chance',
  'clock',
  'lfu',
  'random',
] as const;
export type ReplacementId = (typeof REPLACEMENT_POLICIES)[number];

/** Optimal needs the future reference string, so the live kernel cannot offer it. */
export const ONLINE_REPLACEMENT = ['fifo', 'lru', 'second-chance', 'clock', 'lfu', 'random'] as const;
export type OnlineReplacementId = (typeof ONLINE_REPLACEMENT)[number];

export const DISK_ALGORITHMS = ['fcfs', 'sstf', 'scan', 'cscan', 'look', 'clook'] as const;
export type DiskAlgorithmId = (typeof DISK_ALGORITHMS)[number];

export const FILE_ALLOCATIONS = ['contiguous', 'linked', 'indexed'] as const;
export type FileAllocationId = (typeof FILE_ALLOCATIONS)[number];

const int = (min: number, max: number) => z.number().int().min(min).max(max);

/** Every tunable of the simulated machine, with the bounds that keep a run finite and small. */
export const systemConfigSchema = z.object({
  seed: int(0, 0xffffffff).default(42),
  cores: int(1, 4).default(1),

  scheduler: z.enum(SCHEDULERS).default('rr'),
  quantum: int(1, 1000).default(4),
  contextSwitchCost: int(0, 100).default(0),
  /** Textbook problems differ; 'lower' means priority 1 beats priority 2. */
  priorityOrder: z.enum(['lower', 'higher']).default('lower'),
  /** Aging: effective priority improves by one step per this many ms spent ready. */
  agingInterval: int(1, 1000).default(10),
  /** Time slices for multilevel queues, highest level first. 0 means run to completion (FCFS). */
  levelQuanta: z.array(int(0, 1000)).min(2).max(5).default([4, 8, 0]),
  /** MLFQ moves everything back to the top level this often; 0 disables it. */
  boostInterval: int(0, 100000).default(0),

  /** CPU cost of entering the kernel for a system call. */
  syscallCost: int(0, 20).default(0),

  pageSize: int(16, 65536).default(1024),
  frames: int(1, 256).default(32),
  kernelFrames: int(0, 64).default(0),
  replacement: z.enum(ONLINE_REPLACEMENT).default('lru'),
  swapSlots: int(1, 4096).default(512),
  tlbEntries: int(0, 64).default(8),
  tlbPolicy: z.enum(['lru', 'fifo']).default('lru'),
  /** With ASIDs a context switch keeps the TLB; without them it must be flushed. */
  tlbAsid: z.boolean().default(false),
  tlbNs: int(1, 1000).default(10),
  memoryNs: int(1, 10000).default(100),

  diskAlgorithm: z.enum(DISK_ALGORITHMS).default('look'),
  cylinders: int(10, 1000).default(200),
  initialHead: int(0, 999).default(50),
  /** Head travels this many cylinders per virtual ms. */
  seekCylindersPerMs: int(1, 1000).default(20),
  /** Rotational latency plus transfer, per request. */
  diskServiceMs: int(1, 1000).default(4),

  fsBlocks: int(16, 2048).default(256),
  fsBlockSize: int(16, 4096).default(256),
  fileAllocation: z.enum(FILE_ALLOCATIONS).default('indexed'),

  /** Metrics sampling period; 0 turns it off. */
  sampleInterval: int(0, 10000).default(0),
  trace: z.enum(['full', 'essential', 'off']).default('full'),
  /** Run wait-for-graph cycle detection whenever a lock request blocks. */
  detectDeadlock: z.boolean().default(true),
  /** Create an init process (pid 1) that adopts orphans, as the desktop does. */
  init: z.boolean().default(false),
});

export type SystemConfig = z.infer<typeof systemConfigSchema>;

export function makeConfig(patch: Partial<SystemConfig> = {}): SystemConfig {
  const r = systemConfigSchema.safeParse(patch);
  if (!r.success) {
    const [i] = r.error.issues;
    throw new Error(`${i.path.join('.')}: ${i.message}`);
  }
  const c = r.data;
  if (c.kernelFrames >= c.frames)
    throw new Error('kernelFrames must leave at least one frame for user pages');
  if (c.initialHead >= c.cylinders) c.initialHead = c.cylinders - 1;
  return c;
}

/** Settings that may change while the machine runs. The rest take effect at the next reboot. */
export const HOT_CONFIG = [
  'scheduler',
  'quantum',
  'contextSwitchCost',
  'priorityOrder',
  'agingInterval',
  'boostInterval',
  'syscallCost',
  'replacement',
  'tlbPolicy',
  'tlbAsid',
  'diskAlgorithm',
  'seekCylindersPerMs',
  'diskServiceMs',
  'fileAllocation',
  'trace',
  'detectDeadlock',
] as const satisfies readonly (keyof SystemConfig)[];

/** The configuration behind the live desktop. */
export const DESKTOP_CONFIG: SystemConfig = makeConfig({
  seed: 2026,
  scheduler: 'rr',
  quantum: 4,
  contextSwitchCost: 1,
  syscallCost: 1,
  frames: 48,
  kernelFrames: 6,
  pageSize: 1024,
  tlbEntries: 8,
  sampleInterval: 20,
  init: true,
});
