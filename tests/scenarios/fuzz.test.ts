import { describe, expect, it } from 'vitest';
import { Kernel } from '../../src/kernel/core/Kernel';
import {
  createRng,
  nextFloat,
  nextInt,
  pick,
} from '../../src/kernel/core/RandomGenerator';
import {
  DISK_ALGORITHMS,
  FILE_ALLOCATIONS,
  ONLINE_REPLACEMENT,
  SCHEDULERS,
  makeConfig,
} from '../../src/kernel/core/SystemConfig';
import { fuzzSpec, makeProgram } from '../../src/kernel/core/Workloads';
import { assertInvariants } from '../../src/kernel/debugging/Invariants';
import { Session, fingerprint } from '../../src/kernel/debugging/Session';

function randomConfig(seed: number) {
  const r = createRng(seed ^ 0x5bd1e995);
  return makeConfig({
    seed,
    cores: nextInt(r, 1, 3),
    scheduler: pick(r, SCHEDULERS),
    quantum: nextInt(r, 1, 6),
    contextSwitchCost: nextInt(r, 0, 2),
    syscallCost: nextInt(r, 0, 2),
    frames: nextInt(r, 2, 12),
    kernelFrames: nextInt(r, 0, 1),
    replacement: pick(r, ONLINE_REPLACEMENT),
    tlbEntries: nextInt(r, 0, 6),
    tlbPolicy: pick(r, ['lru', 'fifo'] as const),
    tlbAsid: nextFloat(r) < 0.5,
    diskAlgorithm: pick(r, DISK_ALGORITHMS),
    fileAllocation: pick(r, FILE_ALLOCATIONS),
    swapSlots: nextInt(r, 20, 120),
    sampleInterval: pick(r, [0, 7]),
    boostInterval: pick(r, [0, 25]),
    init: nextFloat(r) < 0.5,
  });
}

function fuzz(seed: number, onStep: (s: Session) => void): Session {
  const r = createRng(seed);
  const ses = new Session(randomConfig(seed), { interval: 40 });
  const k = ses.kernel;
  for (let i = 0; i < nextInt(r, 2, 6); i++)
    ses.dispatch({ type: 'spawn', spec: fuzzSpec(r, i, 1024) });
  for (let n = 0; n < 700; n++) {
    if (!k.queue.hasForegroundWork() && nextFloat(r) < 0.3) break;
    if (nextFloat(r) < 0.06) {
      const pids = [...k.s.processes.keys()];
      const pid = pids.length ? pick(r, pids) : 1;
      switch (nextInt(r, 0, 9)) {
        case 0:
          ses.dispatch({ type: 'kill', pid });
          break;
        case 1:
        case 2:
          ses.dispatch({ type: 'suspend', pid });
          break;
        case 3:
        case 4:
          ses.dispatch({ type: 'resume', pid });
          break;
        case 5:
          ses.dispatch({ type: 'nice', pid, priority: nextInt(r, 0, 9) });
          break;
        case 6:
          ses.dispatch({
            type: 'configure',
            patch: {
              scheduler: pick(r, SCHEDULERS),
              quantum: nextInt(r, 1, 6),
            },
          });
          break;
        case 7:
          ses.dispatch({ type: 'resizeFrames', frames: nextInt(r, 2, 14) });
          break;
        case 8:
          ses.dispatch({ type: 'recoverDeadlock' });
          break;
        case 9:
          ses.dispatch({ type: 'reap' });
          break;
      }
      onStep(ses);
    }
    if (nextFloat(r) < 0.05) ses.advanceTo(k.s.now + nextInt(r, 0, 3));
    ses.stepEvent();
    onStep(ses);
  }
  return ses;
}

describe('whole-kernel fuzzing', () => {
  it.each([0, 1, 2, 3])(
    'invariants hold after every event and command (shard %i, 100 seeds)',
    (shard) => {
      for (let seed = shard * 100 + 1; seed <= shard * 100 + 100; seed++) {
        try {
          fuzz(seed, (s) => assertInvariants(s.kernel.s));
        } catch (e) {
          throw new Error(`seed ${seed}: ${(e as Error).message}`, {
            cause: e,
          });
        }
      }
    },
  );

  it('the same seed gives the same machine, bit for bit', () => {
    for (let seed = 500; seed < 530; seed++) {
      const a = fuzz(seed, () => {});
      const b = fuzz(seed, () => {});
      expect(fingerprint(a.kernel.s)).toBe(fingerprint(b.kernel.s));
      expect(a.kernel.rec.log.items).toEqual(b.kernel.rec.log.items);
    }
  });

  it('stateAt(n) reproduces the state that really existed at step n, commands included', () => {
    for (let seed = 600; seed < 620; seed++) {
      // commands belong to the step they were applied at, so keep the last
      // state per step
      const seen = new Map<number, { fp: string; now: number }>();
      const ses = fuzz(seed, (s) =>
        seen.set(s.step, { fp: fingerprint(s.kernel.s), now: s.kernel.s.now }),
      );
      const live = fingerprint(ses.kernel.s);
      for (const [step, want] of [...seen].filter((_, i) => i % 29 === 0)) {
        const past = ses.stateAt(step);
        past.now = want.now; // the clock can move between events without a journal entry
        expect(fingerprint(past), `seed ${seed} step ${step}`).toBe(want.fp);
      }
      expect(
        fingerprint(ses.kernel.s),
        'inspecting the past must not disturb the present',
      ).toBe(live);
    }
  });

  it('a saved run restores to an identical machine', () => {
    for (let seed = 700; seed < 720; seed++) {
      const run = fuzz(seed, () => {}).save('x');
      const back = Session.restore(JSON.parse(JSON.stringify(run)));
      expect(fingerprint(back.kernel.s), `seed ${seed}`).toBe(run.fingerprint);
    }
  });

  it('a branch starts at its own moment in time and can run on', () => {
    for (let seed = 800; seed < 820; seed++) {
      const ses = fuzz(seed, () => {});
      for (const step of [0, 0.2, 0.5, 0.9, 1].map((x) =>
        Math.floor(x * ses.step),
      )) {
        const b = ses.branch(step);
        const want = step === ses.step ? ses.kernel.s : ses.stateAt(step);
        expect(fingerprint(b.kernel.s), `seed ${seed} step ${step}`).toBe(
          fingerprint(want),
        );
        b.run(400);
        assertInvariants(b.kernel.s);
      }
    }
  });

  it('an undisturbed branch relives the original run', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const ses = new Session({ seed, frames: 6, contextSwitchCost: 1 });
      const r = createRng(seed);
      for (let i = 0; i < 4; i++)
        ses.dispatch({
          type: 'spawn',
          spec: {
            name: `p${i}`,
            pages: 4,
            program: makeProgram(r, { burst: 30, pages: 4, pageSize: 1024 }),
          },
        });
      ses.run();
      const b = ses.branch(Math.floor(ses.step / 3));
      b.run();
      expect(fingerprint(b.kernel.s), `seed ${seed}`).toBe(
        fingerprint(ses.kernel.s),
      );
    }
  });
});

it('a kernel runs a plain FCFS + I/O workload to completion with no interface attached', () => {
  const k = new Kernel({ scheduler: 'fcfs' });
  for (const [name, a, io, b] of [
    ['A', 4, 6, 2],
    ['B', 3, 0, 0],
    ['C', 2, 4, 1],
  ] as const)
    k.dispatch({
      type: 'spawn',
      spec: {
        name,
        program: [
          { op: 'COMPUTE', ms: a },
          ...(io
            ? [{ op: 'IO', ms: io } as const, { op: 'COMPUTE', ms: b } as const]
            : []),
        ],
      },
    });
  k.run();
  expect([...k.s.processes.values()].every((p) => p.completedAt !== null)).toBe(
    true,
  );
  expect(
    k.rec.gantt.items
      .filter((g) => g.kind === 'run')
      .map((g) => `${g.name}:${g.start}-${g.end}`),
  ).toEqual(['A:0-4', 'B:4-7', 'C:7-9', 'A:10-12', 'C:13-14']);
});
