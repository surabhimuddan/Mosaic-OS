import { plural } from '../core/text';
export interface Translation {
  page: number;
  offset: number;
  frame: number | null;
  physical: number | null;
  status: 'ok' | 'page-fault' | 'invalid';
  explanation: string;
}

/** Split a virtual address and map it through a single-level page table (null = not resident). */
export function translate(
  address: number,
  pageSize: number,
  pageTable: readonly (number | null)[],
): Translation {
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new Error('Page size must be a positive integer');
  if (!Number.isInteger(address) || address < 0)
    throw new Error('The address must be a non-negative integer');
  const page = Math.floor(address / pageSize);
  const offset = address % pageSize;
  const split = `page = ⌊${address} / ${pageSize}⌋ = ${page}, offset = ${address} mod ${pageSize} = ${offset}`;
  if (page >= pageTable.length)
    return {
      page,
      offset,
      frame: null,
      physical: null,
      status: 'invalid',
      explanation: `${split}. The process has only ${plural(pageTable.length, 'page')}, so this is an invalid reference and the process is trapped.`,
    };
  const frame = pageTable[page];
  if (frame === null)
    return {
      page,
      offset,
      frame,
      physical: null,
      status: 'page-fault',
      explanation: `${split}. The valid bit is 0: page fault. The OS loads the page and the instruction is retried.`,
    };
  const physical = frame * pageSize + offset;
  return {
    page,
    offset,
    frame,
    physical,
    status: 'ok',
    explanation: `${split}. Page ${page} is in frame ${frame}, so physical = ${frame} × ${pageSize} + ${offset} = ${physical}`,
  };
}

/**
 * Effective access time for a serial TLB lookup, a single-level page table and no page faults:
 * EAT = h(t + m) + (1 - h)(t + 2m). Not valid for multilevel tables, which need more than two
 * memory accesses on a miss; pass `levels` for those.
 */
export function effectiveAccessTime(h: number, t: number, m: number, levels = 1): number {
  if (h < 0 || h > 1) throw new Error('The hit ratio must be between 0 and 1');
  return h * (t + m) + (1 - h) * (t + (levels + 1) * m);
}

/** EAT with page faults: (1 - p) * memory + p * fault service. */
export function demandPagingAccessTime(p: number, memory: number, fault: number): number {
  if (p < 0 || p > 1) throw new Error('The fault rate must be between 0 and 1');
  return (1 - p) * memory + p * fault;
}

export interface TlbStep {
  page: number;
  hit: boolean;
  entries: number[];
  evicted: number | null;
}

/** An isolated TLB over a page reference string, all pages assumed resident. */
export function simulateTlb(pages: readonly number[], entries: number, policy: 'lru' | 'fifo') {
  if (!Number.isInteger(entries) || entries < 1) throw new Error('The TLB needs at least one entry');
  let tlb: number[] = []; // victim end first
  const steps: TlbStep[] = [];
  let hits = 0;
  for (const page of pages) {
    const hit = tlb.includes(page);
    let evicted: number | null = null;
    if (hit) {
      hits++;
      if (policy === 'lru') tlb = [...tlb.filter((p) => p !== page), page];
    } else {
      if (tlb.length >= entries) evicted = tlb.shift()!;
      tlb.push(page);
    }
    steps.push({ page, hit, entries: [...tlb], evicted });
  }
  return { steps, hits, misses: pages.length - hits, hitRatio: pages.length ? hits / pages.length : 0 };
}
