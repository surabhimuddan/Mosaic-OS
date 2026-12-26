import { describe, expect, it } from 'vitest';
import {
  createRng,
  nextInt,
  type RngState,
} from '../../src/kernel/core/RandomGenerator';
import { simulateDisk } from '../../src/kernel/io/DiskScheduler';
import { simulateReplacement } from '../../src/kernel/memory/PageReplacement';

// written without looking at the kernel code
const naive: Record<string, (refs: number[], n: number) => number> = {
  fifo: (refs, n) => {
    const q: number[] = [];
    return refs.filter(
      (p) => !q.includes(p) && (q.push(p), q.length > n && q.shift(), true),
    ).length;
  },
  lru: (refs, n) => {
    let stack: number[] = [];
    return refs.filter((p) => {
      const miss = !stack.includes(p);
      stack = [p, ...stack.filter((x) => x !== p)].slice(0, n);
      return miss;
    }).length;
  },
  optimal: (refs, n) => {
    const mem = new Set<number>();
    const next = (p: number, from: number) => {
      const i = refs.indexOf(p, from);
      return i < 0 ? Infinity : i;
    };
    return refs.filter((p, i) => {
      if (mem.has(p)) return false;
      if (mem.size === n)
        mem.delete(
          [...mem].sort((a, b) => (next(b, i) > next(a, i) ? 1 : -1))[0],
        );
      mem.add(p);
      return true;
    }).length;
  },
  lfu: (refs, n) => {
    // counts restart when a page comes back, ties go to the least recently used
    let mem: { p: number; count: number; last: number }[] = [];
    return refs.filter((p, i) => {
      const hit = mem.find((x) => x.p === p);
      if (hit) {
        hit.count++;
        hit.last = i;
        return false;
      }
      if (mem.length === n)
        mem = mem.sort((a, b) => a.count - b.count || a.last - b.last).slice(1);
      mem.push({ p, count: 1, last: i });
      return true;
    }).length;
  },
  clock: (refs, n) => {
    const ring: { p: number; bit: boolean }[] = [];
    let hand = 0;
    return refs.filter((p) => {
      const hit = ring.find((x) => x.p === p);
      if (hit) {
        hit.bit = true;
        return false;
      }
      if (ring.length < n) ring.push({ p, bit: true });
      else {
        for (; ring[hand].bit; hand = (hand + 1) % n) ring[hand].bit = false;
        ring[hand] = { p, bit: true };
        hand = (hand + 1) % n;
      }
      return true;
    }).length;
  },
};

describe('page replacement against list-based versions', () => {
  it.each(['fifo', 'lru', 'optimal', 'lfu', 'clock'] as const)(
    '%s: same faults on 500 strings',
    (policy) => {
      for (let seed = 1; seed <= 500; seed++) {
        const r = createRng(seed);
        const refs = Array.from({ length: nextInt(r, 5, 60) }, () =>
          nextInt(r, 0, 8),
        );
        const n = nextInt(r, 1, 6);
        const got = simulateReplacement(
          refs.map((page) => ({ page, write: false })),
          n,
          policy,
        ).faults;
        expect(got, `seed ${seed}: ${refs} in ${n}`).toBe(
          naive[policy](refs, n),
        );
      }
    },
  );
});

describe('disk movement against closed formulas', () => {
  // if all requests are there from the start, only the two ends matter
  const world = (r: RngState) => {
    const cyl = Array.from({ length: nextInt(r, 1, 12) }, () =>
      nextInt(r, 0, 199),
    );
    return { cyl, head: nextInt(r, 0, 199), up: nextInt(r, 0, 1) === 1 };
  };
  const formula = {
    fcfs: (c: number[], h: number) =>
      c.reduce((a, x, i) => a + Math.abs(x - (i ? c[i - 1] : h)), 0),
    look: (c: number[], h: number) => {
      const [lo, hi] = [Math.min(...c), Math.max(...c)];
      if (lo >= h) return hi - h;
      return hi > h ? hi - h + (hi - lo) : h - lo;
    },
    scan: (c: number[], h: number, max: number) => {
      const [lo, hi] = [Math.min(...c), Math.max(...c)];
      return lo >= h ? hi - h : max - h + (max - lo);
    },
    clook: (c: number[], h: number) => {
      const [lo, hi] = [Math.min(...c), Math.max(...c)];
      if (lo >= h) return hi - h;
      const under = Math.max(...c.filter((x) => x < h));
      return hi >= h ? hi - h + (hi - lo) + (under - lo) : h - lo + (hi - lo);
    },
    cscan: (c: number[], h: number, max: number) => {
      const [lo, hi] = [Math.min(...c), Math.max(...c)];
      return lo >= h
        ? hi - h
        : max - h + max + Math.max(...c.filter((x) => x < h));
    },
  };
  it.each(['fcfs', 'look', 'scan', 'clook', 'cscan'] as const)(
    '%s on 500 request sets, both directions',
    (a) => {
      for (let seed = 1; seed <= 500; seed++) {
        const { cyl, head, up } = world(createRng(seed));
        const got = simulateDisk(a, {
          requests: cyl.map((cylinder) => ({ cylinder })),
          head,
          direction: up ? 1 : -1,
          min: 0,
          max: 199,
        }).totalMovement;
        // going down is going up on a mirrored disk
        const flip = (x: number) => (up ? x : 199 - x);
        expect(
          got,
          `seed ${seed}: ${cyl} from ${head} ${up ? 'up' : 'down'}`,
        ).toBe(formula[a](cyl.map(flip), flip(head), 199));
      }
    },
  );
});
