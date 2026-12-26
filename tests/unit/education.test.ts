import { describe, expect, it } from 'vitest';
import {
  CHALLENGES,
  type Values,
} from '../../src/features/challenges/challenges';
import {
  TOPICS,
  generateProblem,
  type TopicId,
} from '../../src/features/exam/problems';
import { SCENARIOS } from '../../src/features/scenarios/scenarios';
import { assertInvariants } from '../../src/kernel/debugging/Invariants';
import { Session } from '../../src/kernel/debugging/Session';

describe('exam problems', () => {
  it.each(Object.keys(TOPICS) as TopicId[])(
    '%s: 150 seeds are well formed, accept their own answers and reject nonsense',
    (topic) => {
      for (let seed = 1; seed <= 150; seed++) {
        const p = generateProblem(topic, seed);
        for (const f of p.fields) {
          expect(
            p.check(f.key, p.answers[f.key]),
            `${topic} ${seed} ${f.key}=${p.answers[f.key]}`,
          ).toMatchObject({ ok: true });
          expect(p.check(f.key, 'zzz').ok).toBe(false);
          expect(p.check(f.key, '-99999').ok).toBe(false);
        }
        expect(p.hints.length).toBeGreaterThanOrEqual(2);
        expect(
          JSON.stringify([p.statement, p.hints, p.solution, p.answers]),
        ).not.toMatch(/undefined|NaN/);
      }
    },
  );
  it('is reproducible, and varies with the seed', () => {
    expect(generateProblem('cpu', 7).statement).toEqual(
      generateProblem('cpu', 7).statement,
    );
    expect(
      new Set(
        Array.from({ length: 20 }, (_, i) =>
          JSON.stringify(generateProblem('disk', i).statement),
        ),
      ).size,
    ).toBeGreaterThan(18);
  });
  it('accepts fractions, any valid safe sequence, and recognises common mistakes', () => {
    let diagnosed = 0;
    for (let seed = 1; seed < 60; seed++) {
      const p = generateProblem('disk', seed);
      const f = p.check('total', String(Number(p.answers.total) + 1)).feedback;
      expect(f).toBeUndefined();
      const t = generateProblem('translation', seed);
      if (t.check('page', String(Number(t.answers.page) + 1)).feedback)
        diagnosed++;
    }
    expect(diagnosed).toBeGreaterThan(40);
    const pages = generateProblem('pages', 3);
    expect(pages.answers.ratio).toMatch(/\//);
  });
});

describe('challenges', () => {
  it.each(CHALLENGES.map((c) => [c.id, c] as const))(
    '%s: starts unsolved and has a feasible solution',
    (_id, c) => {
      const initial: Values = Object.fromEntries(
        c.controls.map((x) => [x.key, x.initial]),
      );
      const start = c.evaluate(initial);
      expect(start.passed, JSON.stringify(start)).toBe(false);
      const solved = c.evaluate(c.solution);
      expect(solved.passed, JSON.stringify(solved)).toBe(true);
    },
  );
});

describe('kernel scenarios', () => {
  const run = (id: string) => {
    const s = SCENARIOS.find((x) => x.id === id)!;
    const ses = new Session(s.config);
    for (const c of s.setup)
      expect(ses.dispatch(c)).toMatchObject({ ok: true });
    while (ses.kernel.queue.hasForegroundWork()) {
      ses.stepEvent();
      assertInvariants(ses.kernel.s);
    }
    return ses.kernel;
  };
  it('all run to quiescence with invariants intact', () => {
    for (const s of SCENARIOS) run(s.id);
  });
  it('show what they claim to show', () => {
    expect(run('fork-tree').s.counters.created).toBe(8);
    expect(run('threads-race').s.shared.get('counter')).toBeLessThan(10);
    expect(run('threads-mutex').s.shared.get('counter')).toBe(10);
    expect(run('deadlock').s.counters.deadlocks).toBe(1);
    const msg = run('message-passing');
    const shm = run('shared-memory');
    expect(
      msg.rec.log.items.some(
        (e) => e.type === 'PROCESS_BLOCKED' && e.data!.reason === 'send',
      ),
    ).toBe(true);
    expect(shm.s.shared.get('mailbox')).toBe(4);
    const nb = run('nonblocking');
    expect(nb.s.counters.messages).toBeLessThan(6);
    const th = run('thrashing');
    expect(th.s.counters.pageFaults / th.s.counters.memoryRefs).toBeGreaterThan(
      0.6,
    );
    const pc = run('parent-child')
      .rec.log.items.filter(
        (e) => e.type === 'SYSTEM_CALL' && e.resource === 'wait',
      )
      .map((e) => e.data!.ret);
    expect(pc).toEqual(['2', 'pending', '-1']);
  });
});
