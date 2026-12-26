import { describe, expect, it } from 'vitest';
import { createRng, nextInt } from '../../src/kernel/core/RandomGenerator';
import { DISK_ALGORITHMS } from '../../src/kernel/core/SystemConfig';
import {
  checkSafety,
  computeNeed,
  requestResources,
  safeSequences,
  validateSequence,
  type BankerState,
} from '../../src/kernel/deadlock/BankersAlgorithm';
import {
  analyzeGraph,
  detectDeadlock,
  recoverByTermination,
  type ResourceGraph,
} from '../../src/kernel/deadlock/Detection';
import {
  runFileOps,
  accessCost,
  labFreeSpace,
} from '../../src/kernel/filesystem/AllocationLab';
import { compareTransfer } from '../../src/kernel/io/PollingModel';
import { simulateDisk } from '../../src/kernel/io/DiskScheduler';

const BOOK: BankerState = {
  available: [3, 3, 2],
  allocation: [
    [0, 1, 0],
    [2, 0, 0],
    [3, 0, 2],
    [2, 1, 1],
    [0, 0, 2],
  ],
  max: [
    [7, 5, 3],
    [3, 2, 2],
    [9, 0, 2],
    [2, 2, 2],
    [4, 3, 3],
  ],
};

describe("Banker's algorithm", () => {
  it('computes Need and a safe sequence', () => {
    expect(computeNeed(BOOK)).toEqual([
      [7, 4, 3],
      [1, 2, 2],
      [6, 0, 0],
      [0, 1, 1],
      [4, 3, 1],
    ]);
    const r = checkSafety(BOOK);
    expect(r.safe).toBe(true);
    expect(r.sequence).toEqual([1, 3, 0, 2, 4]);
    expect(r.work).toEqual([10, 5, 7]);
  });

  it('classifies every kind of request', () => {
    expect(requestResources(BOOK, 1, [1, 0, 2]).kind).toBe('granted');
    expect(requestResources(BOOK, 3, [0, 1, 1]).kind).toBe('granted');
    // leaves (0,0,1), not enough for anyone
    expect(requestResources(BOOK, 4, [3, 3, 1]).kind).toBe('unsafe');
    expect(requestResources(BOOK, 1, [2, 0, 0]).kind).toBe('exceeds-max');
    expect(requestResources(BOOK, 0, [4, 0, 0]).kind).toBe('must-wait');
    const after = requestResources(BOOK, 1, [1, 0, 2]);
    if (after.kind !== 'granted') throw new Error();
    const r = requestResources(after.state, 0, [0, 2, 0]);
    expect(r.kind).toBe('unsafe');
    // unsafe doesn't mean deadlocked
    if (r.kind === 'unsafe')
      expect(
        detectDeadlock({
          ...r.state,
          request: r.state.allocation.map((x) => x.map(() => 0)),
        }).deadlocked,
      ).toEqual([]);
  });

  it('accepts any valid order, and enumeration agrees with validation', () => {
    expect(validateSequence(BOOK, [1, 3, 4, 0, 2]).valid).toBe(true);
    expect(validateSequence(BOOK, [0, 1, 2, 3, 4])).toMatchObject({
      valid: false,
      position: 0,
    });
    expect(validateSequence(BOOK, [1, 1, 2, 3, 4]).valid).toBe(false);
    const { sequences, truncated } = safeSequences(BOOK);
    expect(truncated).toBe(false);
    const perms = (xs: number[]): number[][] =>
      xs.length
        ? xs.flatMap((x) =>
            perms(xs.filter((y) => y !== x)).map((p) => [x, ...p]),
          )
        : [[]];
    expect(sequences.length).toBe(
      perms([0, 1, 2, 3, 4]).filter((p) => validateSequence(BOOK, p).valid)
        .length,
    );
  });

  it('the greedy check finds a sequence exactly when one exists', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = createRng(seed);
      const max = Array.from({ length: 4 }, () => [
        nextInt(r, 0, 5),
        nextInt(r, 0, 5),
      ]);
      const allocation = max.map((m) => m.map((x) => nextInt(r, 0, x)));
      const available = [0, 1].map((j) =>
        Math.max(
          nextInt(r, 0, 2),
          Math.max(...max.map((m) => m[j])) -
            allocation.reduce((a, x) => a + x[j], 0),
        ),
      );
      const s = { available, allocation, max };
      expect(checkSafety(s).safe, `seed ${seed}`).toBe(
        safeSequences(s, 1).sequences.length > 0,
      );
    }
  });

  it('rejects inconsistent input', () => {
    expect(() =>
      checkSafety({ available: [1], allocation: [[2]], max: [[1]] }),
    ).toThrow(/declared a maximum/);
    expect(() =>
      checkSafety({ available: [1], allocation: [[0]], max: [[5]] }),
    ).toThrow(/only 1 exist/);
    expect(() =>
      checkSafety({ available: [1, 2], allocation: [[0]], max: [[0]] }),
    ).toThrow(/2 entries/);
    expect(() =>
      checkSafety({ available: [-1], allocation: [[0]], max: [[0]] }),
    ).toThrow(/non-negative/);
  });
});

describe('deadlock detection', () => {
  const alloc = [
    [0, 1, 0],
    [2, 0, 0],
    [3, 0, 3],
    [2, 1, 1],
    [0, 0, 2],
  ];
  it('finds none in the textbook state, then four after one extra request', () => {
    const request = [
      [0, 0, 0],
      [2, 0, 2],
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 2],
    ];
    expect(
      detectDeadlock({ available: [0, 0, 0], allocation: alloc, request })
        .deadlocked,
    ).toEqual([]);
    request[2] = [0, 0, 1];
    const d = { available: [0, 0, 0], allocation: alloc, request };
    expect(detectDeadlock(d).deadlocked).toEqual([1, 2, 3, 4]);
    const rec = recoverByTermination(d);
    expect(detectDeadlock(rec.after).deadlocked).toEqual([]);
    expect(rec.victims.length).toBeGreaterThan(0);
  });

  it('a cycle means deadlock with single instances but not necessarily with several', () => {
    const e = (
      kind: 'assignment' | 'request',
      process: number,
      resource: number,
    ) => ({
      kind,
      process,
      resource,
    });
    const ring: ResourceGraph = {
      processes: 2,
      instances: [1, 1],
      edges: [
        e('assignment', 0, 0),
        e('request', 0, 1),
        e('assignment', 1, 1),
        e('request', 1, 0),
      ],
    };
    expect(analyzeGraph(ring)).toMatchObject({ deadlocked: [0, 1] });
    const multi: ResourceGraph = {
      processes: 3,
      instances: [1, 2],
      edges: [...ring.edges, e('assignment', 2, 1)],
    };
    const a = analyzeGraph(multi);
    expect(a.cycle).not.toBeNull();
    expect(a.deadlocked).toEqual([]);
    expect(() => analyzeGraph({ ...ring, instances: [0, 1] })).toThrow();
  });
});

describe('disk scheduling', () => {
  const book = {
    requests: [98, 183, 37, 122, 14, 124, 65, 67].map((cylinder) => ({
      cylinder,
    })),
    head: 53,
    direction: 1 as const,
    min: 0,
    max: 199,
  };
  it.each([
    ['fcfs', 640],
    ['sstf', 236],
    ['scan', 331], // 53→199 (146) then 199→14 (185)
    ['cscan', 382], // 53→199 (146), 199→0 (199), 0→37 (37)
    ['look', 299], // 53→183 (130) then 183→14 (169)
    ['clook', 322], // 53→183 (130), 183→14 (169), 14→37 (23)
  ] as const)('%s moves %i cylinders', (a, n) => {
    expect(simulateDisk(a, book).totalMovement).toBe(n);
  });
  it('SCAN towards zero moves 236', () => {
    expect(simulateDisk('scan', { ...book, direction: -1 }).totalMovement).toBe(
      236,
    );
    expect(simulateDisk('look', { ...book, direction: -1 }).totalMovement).toBe(
      208,
    );
  });
  it('serves in the textbook order', () => {
    expect(simulateDisk('sstf', book).order).toEqual([
      65, 67, 37, 14, 98, 122, 124, 183,
    ]);
    expect(simulateDisk('clook', book).order).toEqual([
      65, 67, 98, 122, 124, 183, 14, 37,
    ]);
  });
  it('serves every request once, and the track length equals the movement', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = createRng(seed);
      const requests = Array.from({ length: nextInt(r, 1, 15) }, () => ({
        cylinder: nextInt(r, 0, 99),
        arrival: nextInt(r, 0, 60),
      }));
      for (const a of DISK_ALGORITHMS) {
        const x = simulateDisk(a, {
          requests,
          head: nextInt(r, 0, 99),
          direction: 1,
          min: 0,
          max: 99,
        });
        expect([...x.order].sort()).toEqual(
          requests.map((q) => q.cylinder).sort(),
        );
        expect(
          x.track.slice(1).reduce((s, c, i) => s + Math.abs(c - x.track[i]), 0),
        ).toBe(x.totalMovement);
        expect(Math.min(...x.steps.map((s) => s.wait))).toBeGreaterThanOrEqual(
          0,
        );
      }
    }
  });
  it('validates geometry', () => {
    expect(() => simulateDisk('scan', { ...book, head: 500 })).toThrow();
    expect(() =>
      simulateDisk('scan', { ...book, requests: [{ cylinder: 200 }] }),
    ).toThrow(/outside/);
  });
});

describe('file allocation', () => {
  const ops = [
    { type: 'create' as const, name: 'a', blocks: 4 },
    { type: 'create' as const, name: 'b', blocks: 4 },
    { type: 'create' as const, name: 'c', blocks: 4 },
    { type: 'delete' as const, name: 'b' },
    { type: 'create' as const, name: 'd', blocks: 6 },
  ];
  it('contiguous fails on external fragmentation where linked succeeds', () => {
    const c = runFileOps(ops, 'contiguous', 16);
    expect(c.log[4]).toMatchObject({ ok: false });
    expect(c.log[4].text).toMatch(/external fragmentation/);
    expect(
      runFileOps(ops, 'linked', 16).files.find((f) => f.name === 'd')!.extent
        .blocks,
    ).toEqual([4, 5, 6, 7, 12, 13]);
    expect(labFreeSpace(c)).toMatchObject({
      free: 8,
      holes: 2,
      largestHole: 4,
      fragmentation: 0.5,
    });
  });
  it('direct access reads 1, i+1 and 2 blocks', () => {
    const reads = (s: 'contiguous' | 'linked' | 'indexed') =>
      accessCost(runFileOps(ops.slice(0, 1), s, 16).files[0].extent, s, 3)
        .directReads;
    expect([reads('contiguous'), reads('linked'), reads('indexed')]).toEqual([
      1, 4, 2,
    ]);
  });
});

it('polling burns CPU while waiting; interrupts pay per event', () => {
  const slow = compareTransfer({
    deviceUs: 1000,
    units: 10,
    pollUs: 1,
    pollIntervalUs: 0,
    interruptUs: 5,
  });
  expect(slow.polling.cpuShare).toBe(1);
  expect(slow.interrupts.cpuShare).toBeLessThan(0.01);
  const fast = compareTransfer({
    deviceUs: 2,
    units: 100,
    pollUs: 1,
    pollIntervalUs: 0,
    interruptUs: 5,
  });
  expect(fast.polling.elapsedUs).toBeLessThan(fast.interrupts.elapsedUs);
});
