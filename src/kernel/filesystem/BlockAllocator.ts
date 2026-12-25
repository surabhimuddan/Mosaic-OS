import type { FileAllocationId } from '../core/SystemConfig';

/** Physical layout of one file. For indexed allocation the pointers live in a separate index block. */
export interface Extent {
  blocks: number[];
  indexBlock: number | null;
}

export type AllocationOutcome =
  { ok: true; extent: Extent; scanned: number } | { ok: false; reason: string; scanned: number };

/** First fit over a free-space bitmap. `true` means the block is in use. Does not modify the bitmap. */
export function planAllocation(
  bitmap: readonly boolean[],
  count: number,
  strategy: FileAllocationId,
): AllocationOutcome {
  let scanned = 0;
  if (count === 0) return { ok: true, extent: { blocks: [], indexBlock: null }, scanned };
  if (strategy === 'contiguous') {
    let run = 0;
    let free = 0;
    for (let i = 0; i < bitmap.length; i++) {
      scanned++;
      if (bitmap[i]) run = 0;
      else {
        run++;
        free++;
      }
      if (run === count) {
        const start = i - count + 1;
        return {
          ok: true,
          scanned,
          extent: { blocks: Array.from({ length: count }, (_, k) => start + k), indexBlock: null },
        };
      }
    }
    return {
      ok: false,
      scanned,
      reason:
        free >= count
          ? `external fragmentation: ${free} blocks are free but no run of ${count} is contiguous`
          : `disk full: ${count} blocks needed, ${free} free`,
    };
  }
  const need = strategy === 'indexed' ? count + 1 : count;
  const got: number[] = [];
  for (let i = 0; i < bitmap.length && got.length < need; i++) {
    scanned++;
    if (!bitmap[i]) got.push(i);
  }
  if (got.length < need)
    return { ok: false, scanned, reason: `disk full: ${need} blocks needed, ${got.length} free` };
  return strategy === 'indexed'
    ? { ok: true, scanned, extent: { indexBlock: got[0], blocks: got.slice(1) } }
    : { ok: true, scanned, extent: { blocks: got, indexBlock: null } };
}

export function markExtent(bitmap: boolean[], e: Extent, used: boolean): void {
  for (const b of e.indexBlock === null ? e.blocks : [e.indexBlock, ...e.blocks]) {
    if (bitmap[b] === used) throw new Error(`block ${b} ${used ? 'allocated twice' : 'freed twice'}`);
    bitmap[b] = used;
  }
}

/**
 * Disk blocks read to reach logical block `i`, assuming nothing is cached.
 * contiguous: 1 (start + i). linked: i + 1 (follow the chain). indexed: 2 (index block, then data).
 */
export function directAccessBlocks(e: Extent, i: number, strategy: FileAllocationId): number[] {
  if (i < 0 || i >= e.blocks.length) throw new Error(`logical block ${i} is outside the file`);
  if (strategy === 'linked') return e.blocks.slice(0, i + 1);
  if (strategy === 'indexed' && e.indexBlock !== null) return [e.indexBlock, e.blocks[i]];
  return [e.blocks[i]];
}

/** Blocks read to scan the whole file once, keeping the index block in memory. */
export function sequentialAccessBlocks(e: Extent): number[] {
  return e.indexBlock === null ? [...e.blocks] : [e.indexBlock, ...e.blocks];
}

export interface FreeSpace {
  free: number;
  holes: number;
  largestHole: number;
  /** 1 - largest hole / total free; 0 when nothing is free. */
  fragmentation: number;
}

export function freeSpace(bitmap: readonly boolean[]): FreeSpace {
  let free = 0;
  let holes = 0;
  let largestHole = 0;
  let run = 0;
  for (const used of bitmap) {
    if (used) run = 0;
    else {
      free++;
      if (++run === 1) holes++;
      largestHole = Math.max(largestHole, run);
    }
  }
  return { free, holes, largestHole, fragmentation: free ? 1 - largestHole / free : 0 };
}
