import { describe, expect, it } from 'vitest';
import { createRng, nextInt } from '../../src/kernel/core/RandomGenerator';
import { REPLACEMENT_POLICIES } from '../../src/kernel/core/SystemConfig';
import {
  demandPagingAccessTime,
  effectiveAccessTime,
  simulateTlb,
  translate,
} from '../../src/kernel/memory/AddressTranslation';
import {
  buddyAllocate,
  buddyFree,
  createBuddy,
  type BuddyState,
} from '../../src/kernel/memory/BuddyAllocator';
import {
  FIT_STRATEGIES,
  allocate,
  compact,
  createContiguous,
  fitIntoPartitions,
  memoryStats,
  release,
  runFit,
  type ContiguousState,
} from '../../src/kernel/memory/ContiguousAllocation';
import {
  findBelady,
  parseReferenceString,
  simulateReplacement,
  workingSetSizes,
} from '../../src/kernel/memory/PageReplacement';
import {
  compareWithPaging,
  overlappingSegments,
  translateSegment,
} from '../../src/kernel/memory/Segmentation';

const refs = (...p: number[]) => p.map((page) => ({ page }));
const CLASSIC = refs(7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2);
const BELADY = refs(1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5);

describe('page replacement', () => {
  it.each([
    ['fifo', 10],
    ['lru', 9],
    ['optimal', 7],
  ] as const)(
    '%s takes %i faults on the classic string with 3 frames',
    (p, n) => {
      expect(simulateReplacement(CLASSIC, 3, p).faults).toBe(n);
    },
  );

  it("shows Belady's anomaly: FIFO 9 faults with 3 frames, 10 with 4", () => {
    expect(simulateReplacement(BELADY, 3, 'fifo').faults).toBe(9);
    expect(simulateReplacement(BELADY, 4, 'fifo').faults).toBe(10);
    expect(findBelady(BELADY, 5).anomalies).toEqual([4]);
  });

  it('stack algorithms (LRU, Optimal) never show the anomaly, and Optimal is never beaten', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = createRng(seed);
      const s = refs(...Array.from({ length: 40 }, () => nextInt(r, 0, 7)));
      expect(findBelady(s, 7, 'lru').anomalies).toEqual([]);
      expect(findBelady(s, 7, 'optimal').anomalies).toEqual([]);
      const best = simulateReplacement(s, 3, 'optimal').faults;
      for (const p of REPLACEMENT_POLICIES)
        expect(
          simulateReplacement(s, 3, p, { seed }).faults,
          `${p} seed ${seed}`,
        ).toBeGreaterThanOrEqual(best);
    }
  });

  it('Clock and Second Chance are the same policy with different bookkeeping', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = createRng(seed);
      const s = refs(...Array.from({ length: 50 }, () => nextInt(r, 0, 8)));
      const victims = (p: 'clock' | 'second-chance') =>
        simulateReplacement(s, 4, p).steps.map((x) => x.victim);
      expect(victims('clock')).toEqual(victims('second-chance'));
    }
  });

  it('LFU evicts the least referenced page and breaks ties by recency', () => {
    const r = simulateReplacement(refs(1, 1, 2, 3, 4), 3, 'lfu');
    expect(r.steps[4].victim).toBe(2);
  });

  it('counts dirty evictions and hits + faults = references', () => {
    const r = simulateReplacement(parseReferenceString('1w 2 3 4'), 3, 'fifo');
    expect(r).toMatchObject({
      dirtyEvictions: 1,
      hits: 0,
      faults: 4,
      references: 4,
    });
    expect(r.steps[3]).toMatchObject({ victim: 1, writeBack: true });
  });

  it('rejects bad input', () => {
    expect(() => parseReferenceString('1, x')).toThrow(/"x"/);
    expect(() => parseReferenceString(' ')).toThrow();
    expect(() => simulateReplacement(CLASSIC, 0, 'fifo')).toThrow();
  });

  it('computes working sets over a sliding window', () => {
    expect(workingSetSizes(refs(1, 2, 1, 3, 3, 3), 3)).toEqual([
      1, 2, 2, 3, 2, 1,
    ]);
  });
});

describe('address translation', () => {
  it('2500 with 1 KB pages is page 2, offset 452; frame 5 gives 5572', () => {
    expect(translate(2500, 1024, [null, null, 5])).toMatchObject({
      page: 2,
      offset: 452,
      physical: 5572,
      status: 'ok',
    });
  });
  it('separates a page fault from an invalid address', () => {
    expect(translate(100, 1024, [null]).status).toBe('page-fault');
    expect(translate(1024, 1024, [0]).status).toBe('invalid');
    expect(() => translate(-1, 1024, [0])).toThrow();
  });
  it('computes effective access times', () => {
    expect(effectiveAccessTime(0.8, 20, 100)).toBeCloseTo(140, 9); // 0.8*120 + 0.2*220
    expect(effectiveAccessTime(1, 20, 100)).toBe(120);
    expect(effectiveAccessTime(0, 20, 100, 2)).toBe(320);
    expect(demandPagingAccessTime(0.001, 200, 8_000_000)).toBeCloseTo(
      8199.8,
      6,
    );
  });
  it('simulates LRU and FIFO TLBs', () => {
    expect(simulateTlb([1, 2, 1, 3, 1], 2, 'lru')).toMatchObject({
      hits: 2,
      misses: 3,
    });
    expect(simulateTlb([1, 2, 1, 3, 1], 2, 'fifo')).toMatchObject({
      hits: 1,
      misses: 4,
    });
  });
});

describe('contiguous allocation', () => {
  it('solves the textbook partition problem', () => {
    const parts = [100, 500, 200, 300, 600];
    const procs = [212, 417, 112, 426];
    const where = (s: 'first' | 'best' | 'worst') =>
      fitIntoPartitions(parts, procs, s).map((x) =>
        x.partition === null ? null : parts[x.partition],
      );
    expect(where('first')).toEqual([500, 600, 500, null]);
    expect(where('best')).toEqual([300, 500, 200, 600]);
    expect(where('worst')).toEqual([600, 500, 600, null]);
  });

  it('coalesces both neighbours and lets Next Fit continue from its cursor', () => {
    let s = createContiguous(100);
    for (const id of ['a', 'b', 'c']) {
      const r = allocate(s, id, 20, 'next');
      if (!r.ok) throw new Error();
      s = r.state;
    }
    s = release(s, 'a');
    const next = allocate(s, 'd', 10, 'next');
    const first = allocate(s, 'd', 10, 'first');
    expect(next.ok && next.start).toBe(60);
    expect(first.ok && first.start).toBe(0);
    s = release(release(s, 'c'), 'b');
    expect(s.blocks).toHaveLength(1);
  });

  it('reports external fragmentation, which compaction cures', () => {
    let s = createContiguous(40);
    for (const id of ['a', 'b', 'c', 'd'])
      s = (allocate(s, id, 10, 'first') as { state: ContiguousState }).state;
    s = release(release(s, 'a'), 'c');
    expect(memoryStats(s)).toMatchObject({
      free: 20,
      largestHole: 10,
      holes: 2,
      externalIndex: 0.5,
    });
    expect(allocate(s, 'e', 15, 'best')).toMatchObject({
      ok: false,
      compactionWouldHelp: true,
    });
    const c = compact(s);
    expect(c.moved).toBe(20);
    expect(allocate(c.state, 'e', 15, 'best').ok).toBe(true);
  });

  it('accounts for internal fragmentation when sizes are rounded', () => {
    const r = allocate(createContiguous(64, 8), 'a', 10, 'first');
    expect(r.ok && memoryStats(r.state).internal).toBe(6);
  });

  it('blocks always tile memory with no adjacent holes, for every strategy', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = createRng(seed);
      const live: string[] = [];
      const ops = Array.from({ length: 60 }, (_, i) => {
        if (live.length && nextInt(r, 0, 2) === 0)
          return {
            type: 'free' as const,
            id: live.splice(nextInt(r, 0, live.length - 1), 1)[0],
          };
        live.push(`b${i}`);
        return { type: 'alloc' as const, id: `b${i}`, size: nextInt(r, 1, 60) };
      });
      for (const f of FIT_STRATEGIES)
        for (const { blocks } of runFit(ops, f, 256).log) {
          let at = 0;
          blocks.forEach((b, i) => {
            expect(b.start).toBe(at);
            expect(b.owner === null && blocks[i + 1]?.owner === null).toBe(
              false,
            );
            at += b.size;
          });
          expect(at).toBe(256);
        }
    }
  });
});

describe('buddy allocator', () => {
  it('splits down to the needed size and merges back to one block', () => {
    let s: BuddyState = createBuddy(256, 16);
    for (const [id, n] of [
      ['a', 30],
      ['b', 100],
      ['c', 17],
    ] as const) {
      const r = buddyAllocate(s, id, n);
      if ('error' in r) throw new Error(r.error);
      s = r.state;
    }
    expect(
      s.blocks.map((b) => `${b.owner ?? '-'}@${b.start}+${b.size}`),
    ).toEqual(['a@0+32', 'c@32+32', '-@64+64', 'b@128+128']);
    for (const id of ['a', 'b', 'c']) s = buddyFree(s, id).state;
    expect(s.blocks).toEqual([
      { start: 0, size: 256, owner: null, requested: 0 },
    ]);
  });
  it('fails cleanly when nothing fits', () => {
    expect(buddyAllocate(createBuddy(64), 'x', 65)).toHaveProperty('error');
  });
});

describe('segmentation', () => {
  const t = [
    { name: 'code', base: 1400, limit: 1000, access: 'rx' },
    { name: 'data', base: 6300, limit: 400, access: 'rw' },
  ];
  it('translates, bounds-checks and protects', () => {
    expect(translateSegment(t, 1, 53).physical).toBe(6353);
    expect(translateSegment(t, 1, 400).fault).toBe('limit');
    expect(translateSegment(t, 0, 5, 'w').fault).toBe('protection');
    expect(translateSegment(t, 7, 0).fault).toBe('no-segment');
  });
  it('finds overlaps and compares waste with paging', () => {
    expect(
      overlappingSegments([
        ...t,
        { name: 'x', base: 2300, limit: 200, access: 'r' },
      ]),
    ).toEqual([[0, 2]]);
    expect(compareWithPaging(t, 512)).toMatchObject({
      bytes: 1400,
      pages: 3,
      pagingInternal: 136,
    });
  });
});
