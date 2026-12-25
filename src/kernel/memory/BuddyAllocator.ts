import { plural } from '../core/text';
export interface BuddyNode {
  start: number;
  size: number;
  owner: string | null;
  requested: number;
}

export interface BuddyState {
  total: number;
  min: number;
  /** Leaves of the split tree in address order. */
  blocks: BuddyNode[];
}

const isPow2 = (n: number) => Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;

export function createBuddy(total: number, min = 1): BuddyState {
  if (!isPow2(total) || !isPow2(min) || min > total)
    throw new Error('Sizes must be powers of two, with the minimum no larger than the total');
  return { total, min, blocks: [{ start: 0, size: total, owner: null, requested: 0 }] };
}

/** Round up to a power of two, then split the smallest sufficient free block in half until it fits. */
export function buddyAllocate(
  s: BuddyState,
  owner: string,
  requested: number,
): { state: BuddyState; explanation: string } | { error: string } {
  if (!Number.isInteger(requested) || requested < 1) throw new Error('The size must be a positive integer');
  if (s.blocks.some((b) => b.owner === owner)) throw new Error(`${owner} already has a block`);
  let size = s.min;
  while (size < requested) size *= 2;
  const fit = s.blocks.filter((b) => b.owner === null && b.size >= size);
  if (!fit.length) return { error: `No free block of ${size} (for a request of ${requested})` };
  const target = fit.reduce((a, b) => (b.size < a.size ? b : a));
  const blocks = [...s.blocks];
  let i = blocks.indexOf(target);
  let splits = 0;
  while (blocks[i].size > size) {
    const { start, size: z } = blocks[i];
    blocks.splice(
      i,
      1,
      { start, size: z / 2, owner: null, requested: 0 },
      { start: start + z / 2, size: z / 2, owner: null, requested: 0 },
    );
    splits++;
  }
  blocks[i] = { ...blocks[i], owner, requested };
  i = blocks[i].start;
  return {
    state: { ...s, blocks },
    explanation: `${requested} rounds up to ${size}; ${plural(splits, 'split')} produced a block at ${i}. ${size - requested} units are lost to internal fragmentation.`,
  };
}

/** Free a block and merge it with its buddy (address XOR size) for as long as the buddy is free. */
export function buddyFree(s: BuddyState, owner: string): { state: BuddyState; merges: number } {
  const at = s.blocks.findIndex((b) => b.owner === owner);
  if (at < 0) throw new Error(`${owner} has no block`);
  let blocks = s.blocks.map((b, i) => (i === at ? { ...b, owner: null, requested: 0 } : b));
  let cur = blocks[at];
  let merges = 0;
  for (;;) {
    const buddyStart = cur.start ^ cur.size;
    const buddy = blocks.find((b) => b.start === buddyStart && b.size === cur.size && b.owner === null);
    if (!buddy || cur.size === s.total) break;
    const merged: BuddyNode = {
      start: Math.min(cur.start, buddyStart),
      size: cur.size * 2,
      owner: null,
      requested: 0,
    };
    const gone = cur;
    blocks = blocks
      .filter((b) => b !== gone && b !== buddy)
      .concat(merged)
      .sort((a, b) => a.start - b.start);
    cur = merged;
    merges++;
  }
  return { state: { ...s, blocks }, merges };
}
