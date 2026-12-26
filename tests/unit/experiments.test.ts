import { describe, expect, it } from 'vitest';
import { EXPERIMENTS } from '../../src/features/experiments/experiments';
import {
  finder,
  summarise,
  type Row,
} from '../../src/features/experiments/types';

const by = (id: string) => EXPERIMENTS.find((e) => e.id === id)!;
const rows = (id: string, seeds: number[]) =>
  seeds.flatMap((s) => by(id).run(s));

describe('experiments', () => {
  it.each(EXPERIMENTS.map((e) => [e.id, e] as const))(
    '%s is reproducible and describes itself',
    (_id, e) => {
      const a = [1001, 1002].flatMap((s) => e.run(s));
      expect(e.run(1001)).toEqual(e.run(1001));
      expect(a.length).toBeGreaterThan(0);
      for (const r of a)
        for (const [k, v] of Object.entries(r.metrics))
          expect(Number.isFinite(v), k).toBe(true);
      const said = e.observe(finder(summarise(a)));
      expect(said.length).toBeGreaterThan(0);
      for (const s of said) expect(s).not.toMatch(/undefined|NaN|Infinity/);
    },
  );

  it('Optimal has the fewest faults on every single string', () => {
    for (const id of ['B1-patterns', 'B2-frames']) {
      const groups = new Map<string, Row[]>();
      for (const r of rows(id, [1001, 1002, 1003, 1004])) {
        const key = [r.seed, r.workload, r.setting].join();
        groups.set(key, [...(groups.get(key) ?? []), r]);
      }
      for (const [key, g] of groups) {
        const best = g.find((r) => r.algorithm === 'Optimal')!.metrics.faults;
        expect(
          Math.min(...g.map((r) => r.metrics.faults)),
          `${id} ${key}`,
        ).toBe(best);
      }
    }
  });

  it('safety and detection agree with exhaustive search', () => {
    for (const id of ['D1-banker', 'D2-recovery'])
      for (const r of rows(id, [1001, 1002, 1003]))
        for (const [k, v] of Object.entries(r.metrics))
          if (/disagree/i.test(k)) expect(v, `${id} ${k}`).toBe(0);
  });
});
