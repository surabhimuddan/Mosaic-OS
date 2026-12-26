import { z } from 'zod';

// the CSP blocks eval, so turn off zod's code generation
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

// optimal needs the future, so it only works in the lab
export const ONLINE_REPLACEMENT = [
  'fifo',
  'lru',
  'second-chance',
  'clock',
  'lfu',
  'random',
] as const;
export type OnlineReplacementId = (typeof ONLINE_REPLACEMENT)[number];

export const DISK_ALGORITHMS = [
  'fcfs',
  'sstf',
  'scan',
  'cscan',
  'look',
  'clook',
] as const;
export type DiskAlgorithmId = (typeof DISK_ALGORITHMS)[number];

export const FILE_ALLOCATIONS = ['contiguous', 'linked', 'indexed'] as const;
export type FileAllocationId = (typeof FILE_ALLOCATIONS)[number];

const int = (min: number, max: number) => z.number().int().min(min).max(max);

export const systemConfigSchema = z.object({
  seed: int(0, 0xffffffff).default(42),
  cores: int(1, 4).default(1),

  scheduler: z.enum(SCHEDULERS).default('rr'),
  quantum: int(1, 1000).default(4),
  contextSwitchCost: int(0, 100).default(0),
  // 'lower' means priority 1 beats 2
  priorityOrder: z.enum(['lower', 'higher']).default('lower'),
  // ms of waiting per priority step
  agingInterval: int(1, 1000).default(10),
  // highest level first, 0 = run to completion
  levelQuanta: z.array(int(0, 1000)).min(2).max(5).default([4, 8, 0]),
  // 0 = off
  boostInterval: int(0, 100000).default(0),

  syscallCost: int(0, 20).default(0),

  pageSize: int(16, 65536).default(1024),
  frames: int(1, 256).default(32),
  kernelFrames: int(0, 64).default(0),
  replacement: z.enum(ONLINE_REPLACEMENT).default('lru'),
  swapSlots: int(1, 4096).default(512),
  tlbEntries: int(0, 64).default(8),
  tlbPolicy: z.enum(['lru', 'fifo']).default('lru'),
  // without ASIDs the TLB is flushed on every process switch
  tlbAsid: z.boolean().default(false),
  tlbNs: int(1, 1000).default(10),
  memoryNs: int(1, 10000).default(100),

  diskAlgorithm: z.enum(DISK_ALGORITHMS).default('look'),
  cylinders: int(10, 1000).default(200),
  initialHead: int(0, 999).default(50),
  seekCylindersPerMs: int(1, 1000).default(20),
  // rotation + transfer
  diskServiceMs: int(1, 1000).default(4),

  fsBlocks: int(16, 2048).default(256),
  fsBlockSize: int(16, 4096).default(256),
  fileAllocation: z.enum(FILE_ALLOCATIONS).default('indexed'),

  // 0 = off
  sampleInterval: int(0, 10000).default(0),
  trace: z.enum(['full', 'essential', 'off']).default('full'),
  detectDeadlock: z.boolean().default(true),
  // pid 1, adopts orphans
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
    throw new Error(
      'kernelFrames must leave at least one frame for user pages',
    );
  if (c.initialHead >= c.cylinders) c.initialHead = c.cylinders - 1;
  return c;
}

// can change while running, everything else needs a reboot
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
