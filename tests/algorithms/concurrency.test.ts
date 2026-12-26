import { describe, expect, it } from 'vitest';
import {
  createVm,
  explore,
  finished,
  lockCycle,
  runVm,
  stepVm,
  stuck,
  type VmProblem,
} from '../../src/kernel/synchronization/ConcurrencyVM';
import {
  criticalSectionProblem,
  diningProblem,
  petersonProblem,
  producerConsumerProblem,
  raceProblem,
  readersWritersProblem,
} from '../../src/kernel/synchronization/Problems';

const correct = (p: VmProblem) => {
  const e = explore(p, 200_000);
  expect(e.complete, `${p.id} fully explored`).toBe(true);
  expect(e.violation, p.id).toBeNull();
  expect(e.deadlock, p.id).toBeNull();
  expect(
    e.outcomes.map((o) => o.outcome),
    p.id,
  ).toEqual([p.expected]);
};

describe('race condition', () => {
  it('sequential execution is right; interleaving the read and write loses an update', () => {
    expect(
      runVm(raceProblem('none'), { kind: 'sequential' }).at(-1)!.shared.counter,
    ).toBe(2);
    expect(
      runVm(raceProblem('none'), { kind: 'round-robin', quantum: 1 }).at(-1)!
        .shared.counter,
    ).toBe(1);
  });
  it('exactly 2 of the 20 interleavings are correct', () => {
    expect(explore(raceProblem('none')).outcomes).toEqual([
      { outcome: 'counter = 1', schedules: 18n },
      { outcome: 'counter = 2', schedules: 2n },
    ]);
  });
  it('a mutex or binary semaphore fixes every interleaving', () => {
    correct(raceProblem('mutex', 2));
    correct(raceProblem('semaphore', 2));
  });
});

describe('critical section protocols', () => {
  it('no protocol and test-then-set both violate mutual exclusion', () => {
    expect(explore(criticalSectionProblem('none')).violation).not.toBeNull();
    expect(
      explore(criticalSectionProblem('broken-flag')).violation,
    ).not.toBeNull();
    correct(criticalSectionProblem('mutex'));
  });
  it("Peterson's algorithm is correct over its whole state space", () => {
    const e = explore(petersonProblem('correct'));
    expect(e).toMatchObject({
      complete: true,
      violation: null,
      deadlock: null,
    });
  });
  it('swapping the two entry writes breaks it, and the reported schedule replays the failure', () => {
    const p = petersonProblem('swapped');
    const v = explore(p).violation!;
    let s = createVm(p);
    for (const i of v.schedule) s = stepVm(p, s, i);
    expect(s.violation).toMatch(/both in the critical section/);
  });
  it('without the turn variable, exclusion holds but both can spin forever', () => {
    const p = petersonProblem('no-turn');
    expect(explore(p).violation).toBeNull();
    const h = runVm(p, { kind: 'round-robin', quantum: 1 }, 300);
    expect(finished(h.at(-1)!)).toBe(false);
  });
});

describe('producer-consumer', () => {
  it('semaphore and monitor versions are correct', () => {
    for (const variant of ['semaphores', 'monitor'] as const)
      correct(
        producerConsumerProblem({
          producers: 1,
          consumers: 1,
          capacity: 2,
          items: 3,
          variant,
        }),
      );
    correct(
      producerConsumerProblem({
        producers: 2,
        consumers: 1,
        capacity: 1,
        items: 1,
        variant: 'semaphores',
      }),
    );
  });
  it('taking the mutex first deadlocks', () => {
    expect(
      explore(
        producerConsumerProblem({
          producers: 1,
          consumers: 1,
          capacity: 1,
          items: 2,
          variant: 'wrong-order',
        }),
      ).deadlock,
    ).not.toBeNull();
  });
  it('without synchronisation the buffer underflows', () => {
    expect(
      explore(
        producerConsumerProblem({
          producers: 1,
          consumers: 1,
          capacity: 1,
          items: 2,
          variant: 'unprotected',
        }),
      ).violation!.message,
    ).toMatch(/underflow|overflow/);
  });
});

describe('readers-writers', () => {
  it.each(['readers', 'writers', 'fair'] as const)(
    '%s policy never lets a writer share',
    (policy) => {
      correct(
        readersWritersProblem({ readers: 2, writers: 1, rounds: 1, policy }),
      );
    },
  );
  it('readers really do overlap', () => {
    const p = readersWritersProblem({
      readers: 2,
      writers: 0,
      rounds: 1,
      policy: 'readers',
      accessSteps: 8,
    });
    const both = runVm(p, { kind: 'round-robin', quantum: 1 }).some((s) =>
      s.threads.every(
        (t, i) => p.threads[i].program[t.pc]?.region === 'critical',
      ),
    );
    expect(both).toBe(true);
  });
  it('reader preference makes the writer wait longer than writer preference does', () => {
    const waited = (policy: 'readers' | 'writers') =>
      runVm(
        readersWritersProblem({
          readers: 3,
          writers: 1,
          rounds: 4,
          policy,
          accessSteps: 8,
        }),
        {
          kind: 'round-robin',
          quantum: 1,
        },
      ).findIndex((s) => s.last?.text === 'WRITE the data');
    expect(waited('readers')).toBeGreaterThan(waited('writers'));
  });
});

describe('dining philosophers', () => {
  it('naive acquisition deadlocks under round robin, with a real lock cycle of five', () => {
    const s = runVm(diningProblem(5, 1, 'naive'), {
      kind: 'round-robin',
      quantum: 1,
    }).at(-1)!;
    expect(stuck(s)).toBe(true);
    expect(lockCycle(s)).toHaveLength(5);
  });
  it.each(['ordered', 'waiter', 'limited'] as const)(
    '%s is deadlock-free in every interleaving (3 philosophers)',
    (s) => {
      correct(diningProblem(3, 1, s));
    },
  );
  it.each(['ordered', 'waiter', 'limited'] as const)(
    '%s lets five philosophers finish two meals',
    (s) => {
      expect(
        finished(
          runVm(diningProblem(5, 2, s), { kind: 'round-robin', quantum: 1 }).at(
            -1,
          )!,
        ),
      ).toBe(true);
    },
  );
});
