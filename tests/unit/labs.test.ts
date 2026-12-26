import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GUIDED_LABS } from '../../src/features/labs/labs';
import { SCENARIOS } from '../../src/features/scenarios/scenarios';

describe('guided labs', () => {
  it('has the twenty required labs in order, each complete', () => {
    expect(GUIDED_LABS.map((l) => l.no)).toEqual(
      Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(2, '0')),
    );
    for (const l of GUIDED_LABS) {
      expect(l.viva, l.no).toHaveLength(5);
      for (const list of [
        l.prerequisites,
        l.theory,
        l.algorithm,
        l.tools,
        l.steps,
        l.output,
        l.mistakes,
      ])
        expect(list.length, l.no).toBeGreaterThan(0);
      for (const text of [
        l.aim,
        l.pseudocode,
        l.setup,
        l.explanation,
        l.exercise,
        l.code.text,
      ])
        expect(text.length, l.no).toBeGreaterThan(20);
      for (const t of l.tools)
        if (t.type === 'scenario')
          expect(SCENARIOS.map((s) => s.id)).toContain(t.id);
    }
  });

  for (const l of GUIDED_LABS)
    for (const o of l.output)
      if (o.holds)
        it(`lab ${l.no}: ${o.text}`, () => expect(o.holds!()).toBe(true));
});

// the app only shows these listings, so compile them here
const has = (cmd: string) => spawnSync(cmd, ['--version']).status === 0;
describe('reference listings', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'mosaic-labs-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  for (const l of GUIDED_LABS)
    it.skipIf(!has(l.code.lang === 'c' ? 'gcc' : 'python3'))(
      `lab ${l.no} listing builds (${l.code.lang})`,
      () => {
        const file = join(
          dir,
          `lab${l.no}.${l.code.lang === 'c' ? 'c' : 'py'}`,
        );
        writeFileSync(file, l.code.text);
        if (l.code.lang === 'c')
          execFileSync(
            'gcc',
            [
              '-std=gnu11',
              '-Wall',
              '-Wextra',
              '-Werror',
              '-pthread',
              '-o',
              join(dir, `lab${l.no}`),
              file,
            ],
            { stdio: 'pipe' },
          );
        else
          execFileSync('python3', ['-m', 'py_compile', file], {
            stdio: 'pipe',
          });
      },
    );
});
