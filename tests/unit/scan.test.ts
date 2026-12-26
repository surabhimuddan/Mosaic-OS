import { describe, expect, it } from 'vitest';
import { MAX_TEXT } from '../../src/kernel/core/Commands';
import {
  nextName,
  replaySteps,
  type MemoryStep,
} from '../../src/apps/memory/Allocation';
import { validateGraph } from '../../src/kernel/deadlock/Detection';
import { MAX_JOURNAL, Session } from '../../src/kernel/debugging/Session';
import { runFileOps } from '../../src/kernel/filesystem/AllocationLab';
import {
  MAX_NODES,
  VirtualFileSystem,
  createFs,
  exportImage,
  importImage,
} from '../../src/kernel/filesystem/VirtualFileSystem';
import {
  INTERACTIVE_EVENTS,
  runCpuLab,
} from '../../src/kernel/scheduling/CpuLab';
import { Shell } from '../../src/kernel/shell/Shell';
import { tokenize } from '../../src/kernel/shell/Tokenizer';
import { FIT_STRATEGIES } from '../../src/kernel/memory/ContiguousAllocation';
import { fsImageSchema, savedRunSchema } from '../../src/storage/schemas';
import {
  addWindow,
  clampWindow,
  setArea,
  setGeometry,
  useWindows,
} from '../../src/stores/windows';

describe('the virtual disk', () => {
  const make = (blocks = 64, size = 16) => {
    const fs = createFs(blocks, size);
    return { fs, v: new VirtualFileSystem(fs) };
  };

  it('never holds more files than can be stored and loaded again', () => {
    const { fs, v } = make();
    for (let i = 0; i < MAX_NODES; i++) v.create(`/f${i}`, 'file', 0, 'linked');
    expect(() => v.create('/one-more', 'file', 0, 'linked')).toThrow(
      /the most it can hold/,
    );
    expect(fsImageSchema.safeParse(exportImage(fs)).success).toBe(true);
  });

  it('keeps every path short enough to be stored, also when a folder is renamed', () => {
    const { v } = make();
    let path = '';
    for (let i = 0; i < 7; i++)
      v.create((path += `/${'d'.repeat(63)}`), 'dir', 0, 'linked');
    expect(() =>
      v.create(`${path}/${'x'.repeat(60)}`, 'dir', 0, 'linked'),
    ).toThrow(/at most 500/);
    v.create('/outer', 'dir', 0, 'linked');
    v.create(`/${'e'.repeat(50)}`, 'dir', 0, 'linked');
    v.rename(`/${'d'.repeat(63)}`, '/outer/d', 0);
    expect(() =>
      v.rename('/outer', `/${'e'.repeat(50)}/${'o'.repeat(64)}`, 0),
    ).toThrow(/at most 500/);
  });

  it('remembers what is read-only', () => {
    const { fs, v } = make();
    v.write(v.create('/a', 'file', 0, 'linked').id, 'keep', 0, 'linked');
    v.get('/a').writable = false;
    const image = fsImageSchema.parse(
      JSON.parse(JSON.stringify(exportImage(fs))),
    );
    const other = createFs(64, 16);
    expect(importImage(other, image, 'linked')).toEqual([]);
    expect(new VirtualFileSystem(other).get('/a').writable).toBe(false);
  });

  it('deletes no folder that is protected or holds something protected', () => {
    const { v } = make();
    v.create('/d', 'dir', 0, 'linked');
    v.create('/d/f', 'file', 0, 'linked').writable = false;
    v.create('/d/g', 'file', 0, 'linked');
    expect(() => v.remove('/d', true)).toThrow('f is read-only');
    expect(v.lookup('/d/g')).not.toBeNull();
    v.get('/d/f').writable = true;
    v.get('/d').writable = false;
    for (const change of [
      () => v.remove('/d/g'),
      () => v.rename('/d/g', '/g', 0),
      () => v.rename('/d/g', '/d/h', 0),
    ])
      expect(change).toThrow('d is read-only');
    v.get('/d').writable = true;
    v.remove('/d', true);
    expect(v.lookup('/d')).toBeNull();
  });

  it('loads all files when the disk has no room left for index blocks', () => {
    const { fs, v } = make(12, 16);
    for (const n of 'abcdef')
      v.write(
        v.create(`/${n}`, 'file', 0, 'linked').id,
        'x'.repeat(32),
        0,
        'linked',
      );
    const other = createFs(12, 16);
    expect(importImage(other, exportImage(fs), 'indexed')).toEqual([]);
    expect(exportImage(other)).toEqual(exportImage(fs));
  });
});

describe('recorded runs', () => {
  it('refuse a command that would make the run impossible to export', () => {
    const s = new Session({});
    const big = {
      type: 'fs',
      pid: 1,
      op: { kind: 'write', path: '/a', content: 'x'.repeat(MAX_TEXT + 1) },
    };
    expect(s.dispatch(big as never)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/at most/),
    });
    expect(
      s.dispatch({
        type: 'spawn',
        spec: { name: 'n'.repeat(601), program: [] },
      }),
    ).toMatchObject({
      ok: false,
    });
    expect(
      savedRunSchema.safeParse(JSON.parse(JSON.stringify(s.save('x')))).success,
    ).toBe(true);
  });

  it('say so when they are too long to save', () => {
    const s = new Session({});
    for (let i = 0; i <= MAX_JOURNAL; i++) s.dispatch({ type: 'reap' });
    expect(() => s.save('x')).toThrow(/too long to save/);
  });
});

describe('the shell', () => {
  const sh = () => new Shell(new Session({}), () => 0);

  it('redirects the output of any command, with or without spaces', () => {
    const s = sh();
    expect(s.exec('echo hi>/a').error).toBeFalsy();
    expect(s.exec('cat /a').output).toEqual(['hi']);
    s.exec('ls / > /list');
    expect(s.exec('cat /list').output.join('\n')).toContain('a');
    expect(tokenize('echo "a > b"')).toEqual({
      words: ['echo', 'a > b'],
      redirect: null,
    });
    for (const bad of ['ls >', '> /a', 'ls > a > b', 'ls > a b'])
      expect(s.exec(bad).error).toBe(true);
    expect(s.exec('cat /a').output).toEqual(['hi']);
  });

  it('moves a file into a folder', () => {
    const s = sh();
    for (const c of ['mkdir /d', 'echo hi > /a', 'mv /a /d'])
      expect(s.exec(c).error).toBeFalsy();
    expect(s.exec('cat /d/a').output).toEqual(['hi']);
    expect(s.exec('mv /d /d').error).toBe(true);
  });
});

describe('the labs', () => {
  it('stop a schedule that would freeze the page, with a reason', () => {
    const jobs = Array.from({ length: 20 }, (_, i) => ({
      name: `p${i}`,
      arrival: 0,
      bursts: [10_000],
    }));
    const start = Date.now();
    expect(() =>
      runCpuLab(jobs, { scheduler: 'rr', quantum: 1 }, INTERACTIVE_EVENTS),
    ).toThrow(/longer quantum/);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it('refuse a request that could never be met', () => {
    const request = { kind: 'request', process: 0, resource: 0 } as const;
    const g = { processes: 1, instances: [1], edges: [request, request] };
    expect(() => validateGraph(g)).toThrow(
      'R0 has only 1 instance, so P0 cannot request 2',
    );
    expect(() => validateGraph({ ...g, instances: [2] })).not.toThrow();
  });

  it('replay the same steps under every strategy, also when one of them refused a request', () => {
    // first fit has room for D, worst fit does not
    const steps: MemoryStep[] = [
      { type: 'alloc', id: 'A', size: 300 },
      { type: 'alloc', id: 'B', size: 200 },
      { type: 'free', id: 'A' },
      { type: 'alloc', id: 'C', size: 300 },
      { type: 'alloc', id: 'D', size: 500 },
      { type: 'free', id: 'D' },
      { type: 'compact' },
    ];
    const texts = FIT_STRATEGIES.map((f) =>
      replaySteps(steps, f, 1)
        .log.map((l) => l.text)
        .join('\n'),
    );
    expect(texts.some((t) => t.includes('Freed D'))).toBe(true);
    expect(texts.some((t) => t.includes('nothing to free'))).toBe(true);
    expect(replaySteps(steps, 'first', 1).stats.holes).toBe(1);
  });

  it('never give two processes the same name', () => {
    const used = new Set<string>();
    for (let i = 0; i < 60; i++) used.add(nextName(used));
    expect(used.size).toBe(60);
    used.delete('P40');
    expect(nextName(used)).toBe('P40');
  });

  it('count a file that was never stored once, not again when it is deleted', () => {
    const { log } = runFileOps(
      [
        { type: 'create', name: 'big', blocks: 99 },
        { type: 'delete', name: 'big' },
      ],
      'linked',
      10,
    );
    expect(log.map((l) => l.ok)).toEqual([false, true]);
  });
});

describe('windows', () => {
  it('get their size back when the browser window grows again', () => {
    setArea({ w: 1280, h: 680 });
    const { id } = addWindow('calculator', {});
    setGeometry(id, { x: 100, y: 50, w: 700, h: 500 });
    const geometry = () => {
      const { x, y, w, h } = useWindows
        .getState()
        .windows.find((v) => v.id === id)!;
      return { x, y, w, h };
    };
    setArea({ w: 400, h: 300 });
    expect(geometry()).toMatchObject({ w: 400, h: 300 });
    setArea({ w: 1280, h: 680 });
    expect(geometry()).toEqual({ x: 100, y: 50, w: 700, h: 500 });
    expect(
      clampWindow({ x: 5000, y: 5000, w: 300, h: 220 }, { w: 1280, h: 680 }),
    ).toMatchObject({
      x: 1200,
      y: 644,
    });
  });
});
