export const FIT_STRATEGIES = ['first', 'best', 'worst', 'next'] as const;
export type FitStrategy = (typeof FIT_STRATEGIES)[number];
export const FIT_NAMES: Record<FitStrategy, string> = {
  first: 'First Fit',
  best: 'Best Fit',
  worst: 'Worst Fit',
  next: 'Next Fit',
};

export interface MemoryBlock {
  start: number;
  size: number;
  /** null is a hole. */
  owner: string | null;
  /** Bytes asked for; the rest of the block is internal fragmentation. */
  requested: number;
}

export interface ContiguousState {
  total: number;
  /** Sizes are rounded up to a multiple of this. 1 means no internal fragmentation. */
  unit: number;
  /** Sorted by address and covering memory exactly; adjacent holes are always merged. */
  blocks: MemoryBlock[];
  /** Next Fit resumes its search at this address. */
  cursor: number;
}

export interface MemoryStats {
  used: number;
  free: number;
  holes: number;
  largestHole: number;
  /** Sum of (block size - requested size) over allocated blocks. */
  internal: number;
  /** 1 - largest hole / total free: 0 means all free memory is one hole. */
  externalIndex: number;
  utilization: number;
}

export type AllocateResult =
  | { ok: true; start: number; probes: number; state: ContiguousState; explanation: string }
  | { ok: false; probes: number; reason: string; compactionWouldHelp: boolean };

export function createContiguous(total: number, unit = 1, reserved = 0): ContiguousState {
  if (total < 1 || unit < 1 || reserved < 0 || reserved >= total)
    throw new Error('Invalid memory dimensions');
  const blocks: MemoryBlock[] = [];
  if (reserved) blocks.push({ start: 0, size: reserved, owner: 'kernel', requested: reserved });
  blocks.push({ start: reserved, size: total - reserved, owner: null, requested: 0 });
  return { total, unit, blocks, cursor: reserved };
}

/** Pure: returns a new state. `probes` counts holes examined, a proxy for search effort. */
export function allocate(
  s: ContiguousState,
  owner: string,
  requested: number,
  strategy: FitStrategy,
): AllocateResult {
  if (!Number.isInteger(requested) || requested < 1) throw new Error('The size must be a positive integer');
  if (s.blocks.some((b) => b.owner === owner)) throw new Error(`${owner} already has a block`);
  const size = Math.ceil(requested / s.unit) * s.unit;
  let holes = s.blocks.filter((b) => b.owner === null);
  if (strategy === 'next') {
    // Start with the hole containing the cursor or the first one after it, then wrap around.
    const i = holes.findIndex((h) => h.start + h.size > s.cursor);
    if (i > 0) holes = [...holes.slice(i), ...holes.slice(0, i)];
  }
  let probes = 0;
  let chosen: MemoryBlock | null = null;
  for (const h of holes) {
    probes++;
    if (h.size < size) continue;
    if (
      !chosen ||
      (strategy === 'best' && h.size < chosen.size) ||
      (strategy === 'worst' && h.size > chosen.size)
    )
      chosen = h;
    if (strategy === 'first' || strategy === 'next') break;
  }
  if (!chosen) {
    const free = holes.reduce((a, h) => a + h.size, 0);
    return {
      ok: false,
      probes,
      compactionWouldHelp: free >= size,
      reason:
        free >= size
          ? `External fragmentation: ${free} units are free but the largest hole is ${Math.max(0, ...holes.map((h) => h.size))}`
          : `Out of memory: ${size} units needed, ${free} free`,
    };
  }
  const { start, size: holeSize } = chosen;
  const blocks = s.blocks.flatMap((b) => {
    if (b !== chosen) return [b];
    const out: MemoryBlock[] = [{ start, size, owner, requested }];
    if (holeSize > size) out.push({ start: start + size, size: holeSize - size, owner: null, requested: 0 });
    return out;
  });
  const why = {
    first: 'the first hole large enough',
    next: `the first hole large enough at or after address ${s.cursor}`,
    best: 'the smallest hole that is large enough',
    worst: 'the largest hole',
  }[strategy];
  return {
    ok: true,
    start,
    probes,
    state: { ...s, blocks, cursor: start + size >= s.total ? 0 : start + size },
    explanation: `${owner} (${requested}) goes to address ${start}, ${why} (hole of ${holeSize}), leaving ${holeSize - size}.`,
  };
}

function coalesce(blocks: MemoryBlock[]): MemoryBlock[] {
  const out: MemoryBlock[] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (last && last.owner === null && b.owner === null) last.size += b.size;
    else out.push({ ...b });
  }
  return out;
}

export function release(s: ContiguousState, owner: string): ContiguousState {
  if (owner === 'kernel') throw new Error('Kernel memory cannot be released');
  if (!s.blocks.some((b) => b.owner === owner)) throw new Error(`${owner} has no block`);
  return {
    ...s,
    blocks: coalesce(s.blocks.map((b) => (b.owner === owner ? { ...b, owner: null, requested: 0 } : b))),
  };
}

/** Slide every allocation down. `moved` is the number of units copied: the cost of compaction. */
export function compact(s: ContiguousState): { state: ContiguousState; moved: number } {
  let at = 0;
  let moved = 0;
  const blocks: MemoryBlock[] = [];
  for (const b of s.blocks) {
    if (b.owner === null) continue;
    if (b.start !== at) moved += b.size;
    blocks.push({ ...b, start: at });
    at += b.size;
  }
  if (at < s.total) blocks.push({ start: at, size: s.total - at, owner: null, requested: 0 });
  return { state: { ...s, blocks, cursor: at >= s.total ? 0 : at }, moved };
}

export function memoryStats(s: ContiguousState): MemoryStats {
  const holes = s.blocks.filter((b) => b.owner === null);
  const free = holes.reduce((a, h) => a + h.size, 0);
  const largestHole = Math.max(0, ...holes.map((h) => h.size));
  return {
    used: s.total - free,
    free,
    holes: holes.length,
    largestHole,
    internal: s.blocks.reduce((a, b) => a + (b.owner ? b.size - b.requested : 0), 0),
    externalIndex: free ? 1 - largestHole / free : 0,
    utilization: (s.total - free) / s.total,
  };
}

export type MemoryOp = { type: 'alloc'; id: string; size: number } | { type: 'free'; id: string };

export interface FitRun {
  strategy: FitStrategy;
  state: ContiguousState;
  succeeded: number;
  failed: number;
  probes: number;
  peakExternalIndex: number;
  meanExternalIndex: number;
  log: { op: MemoryOp; ok: boolean; text: string; stats: MemoryStats; blocks: MemoryBlock[] }[];
}

/** Run a request sequence. Freeing something whose allocation failed is ignored, so all strategies see the same input. */
export function runFit(ops: MemoryOp[], strategy: FitStrategy, total: number, unit = 1): FitRun {
  let state = createContiguous(total, unit);
  const run: FitRun = {
    strategy,
    state,
    succeeded: 0,
    failed: 0,
    probes: 0,
    peakExternalIndex: 0,
    meanExternalIndex: 0,
    log: [],
  };
  let sum = 0;
  for (const op of ops) {
    let ok = true;
    let text: string;
    if (op.type === 'alloc') {
      const r = allocate(state, op.id, op.size, strategy);
      run.probes += r.probes;
      ok = r.ok;
      if (r.ok) {
        state = r.state;
        run.succeeded++;
        text = r.explanation;
      } else {
        run.failed++;
        text = `${op.id} (${op.size}) fails. ${r.reason}.`;
      }
    } else if (state.blocks.some((b) => b.owner === op.id)) {
      state = release(state, op.id);
      text = `${op.id} is freed; adjacent holes merge.`;
    } else text = `${op.id} was never allocated; nothing to free.`;
    const stats = memoryStats(state);
    sum += stats.externalIndex;
    run.peakExternalIndex = Math.max(run.peakExternalIndex, stats.externalIndex);
    run.log.push({ op, ok, text, stats, blocks: state.blocks });
  }
  run.meanExternalIndex = ops.length ? sum / ops.length : 0;
  run.state = state;
  return run;
}

/** The textbook fixed-partition exercise: place processes into given holes. */
export function fitIntoPartitions(partitions: number[], processes: number[], strategy: FitStrategy) {
  const free = [...partitions];
  let cursor = 0;
  return processes.map((size) => {
    const order =
      strategy === 'next' ? free.map((_, i) => (cursor + i) % free.length) : free.map((_, i) => i);
    let best = -1;
    for (const i of order) {
      if (free[i] < size) continue;
      if (
        best < 0 ||
        (strategy === 'best' && free[i] < free[best]) ||
        (strategy === 'worst' && free[i] > free[best])
      )
        best = i;
      if (strategy === 'first' || strategy === 'next') break;
    }
    if (best >= 0) {
      free[best] -= size;
      cursor = best;
    }
    return { size, partition: best < 0 ? null : best, left: best < 0 ? null : free[best] };
  });
}
