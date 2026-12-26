import { describe, expect, it } from 'vitest';
import { Kernel } from '../../src/kernel/core/Kernel';
import { createRng } from '../../src/kernel/core/RandomGenerator';
import { plural } from '../../src/kernel/core/text';
import { makeProgram } from '../../src/kernel/core/Workloads';
import {
  Session,
  cloneState,
  fingerprint,
} from '../../src/kernel/debugging/Session';
import { buildView, openSegments } from '../../src/kernel/debugging/View';
import { Shell } from '../../src/kernel/shell/Shell';
import { niceTop } from '../../src/ui/format';

describe('fixed bugs stay fixed', () => {
  it('a process never has more page faults than memory references', () => {
    const r = createRng(4);
    const k = new Kernel({ seed: 4, frames: 3 });
    for (let i = 0; i < 4; i++)
      k.dispatch({
        type: 'spawn',
        spec: {
          name: `p${i}`,
          pages: 6,
          program: makeProgram(r, {
            burst: 40,
            pages: 6,
            pageSize: 1024,
            ioEvery: 0,
          }),
        },
      });
    while (k.step())
      for (const p of k.s.processes.values())
        expect(p.pageFaults).toBeLessThanOrEqual(p.memoryRefs);
    expect([...k.s.processes.values()].some((p) => p.pageFaults > 0)).toBe(
      true,
    );
  });

  it('echo with > writes a file', () => {
    const s = new Session({});
    const sh = new Shell(s, () => 0);
    expect(sh.exec('echo "one two" > /a.txt').error).toBeFalsy();
    expect(sh.exec('cat /a.txt').output.join('')).toBe('one two');
  });

  it('the interval still in progress is part of the picture', () => {
    const k = new Kernel({ contextSwitchCost: 0 });
    k.dispatch({
      type: 'spawn',
      spec: { name: 'a', program: [{ op: 'COMPUTE', ms: 50 }] },
    });
    k.advanceTo(10);
    expect(k.rec.gantt.items.filter((g) => g.kind === 'run')).toEqual([]);
    expect(openSegments(buildView(k))).toMatchObject([
      { kind: 'run', name: 'a', start: 0, end: 10 },
    ]);
  });

  it('a checkpoint is unaffected by what the machine does next', () => {
    const s = new Session({ seed: 2 });
    const r = s.dispatch({
      type: 'spawn',
      spec: {
        name: 'app',
        kind: 'app',
        program: [{ op: 'COMPUTE', ms: 3 }, { op: 'WAIT_INPUT' }],
      },
    });
    const pid = r.ok ? r.pid! : -1;
    s.advanceTo(10);
    const copy = cloneState(s.kernel.s);
    const before = fingerprint(copy);
    // input extends the program, which snapshots share with the live machine
    for (let i = 0; i < 5; i++)
      s.dispatch({ type: 'input', pid, work: [{ op: 'COMPUTE', ms: 2 }] });
    s.advanceTo(60);
    expect(fingerprint(copy)).toBe(before);
    expect(fingerprint(s.kernel.s)).not.toBe(before);
  });

  it('writes counts as English and chart tops as round numbers', () => {
    expect([
      plural(1, 'process', 'processes'),
      plural(3, 'process', 'processes'),
      plural(0, 'file'),
    ]).toEqual(['1 process', '3 processes', '0 files']);
    for (const x of [1, 3, 7, 21.6, 99, 101, 4321]) {
      const top = niceTop(x, true);
      expect(top).toBeGreaterThanOrEqual(x);
      expect(Number.isInteger(top)).toBe(true);
    }
  });
});
