import { describe, expect, it } from 'vitest';
import { EventQueue, createEventQueue } from '../../src/kernel/core/EventQueue';
import {
  createRng,
  nextFloat,
  nextInt,
} from '../../src/kernel/core/RandomGenerator';
import { makeConfig } from '../../src/kernel/core/SystemConfig';
import {
  VirtualFileSystem,
  createFs,
  exportImage,
  importImage,
  normalizePath,
} from '../../src/kernel/filesystem/VirtualFileSystem';
import {
  createMutex,
  mutexAcquire,
  mutexRelease,
} from '../../src/kernel/synchronization/Mutex';
import {
  createSemaphore,
  semSignal,
  semWait,
} from '../../src/kernel/synchronization/Semaphore';
import { TRANSITIONS } from '../../src/kernel/process/ProcessManager';
import { parseArgs, tokenize } from '../../src/kernel/shell/Tokenizer';
import { evaluate } from '../../src/utils/calculator';

describe('event queue', () => {
  it('orders by time, then type priority, then insertion', () => {
    const q = new EventQueue(createEventQueue());
    q.push('SCHEDULER_INVOKED', 5);
    q.push('TIME_QUANTUM_EXPIRED', 5);
    q.push('PROCESS_ARRIVAL', 5, { pid: 1 });
    q.push('PROCESS_ARRIVAL', 5, { pid: 2 });
    q.push('CPU_BURST_COMPLETE', 5);
    q.push('SCHEDULER_INVOKED', 1);
    const out: string[] = [];
    for (let e = q.pop(); e; e = q.pop()) out.push(`${e.type}${e.pid ?? ''}`);
    expect(out).toEqual([
      'SCHEDULER_INVOKED',
      'CPU_BURST_COMPLETE',
      'PROCESS_ARRIVAL1',
      'PROCESS_ARRIVAL2',
      'TIME_QUANTUM_EXPIRED',
      'SCHEDULER_INVOKED',
    ]);
  });

  it('matches a sorted list under random pushes, pops and cancellations', () => {
    const r = createRng(9);
    const q = new EventQueue(createEventQueue());
    const model: { id: number; time: number }[] = [];
    for (let i = 0; i < 20_000; i++) {
      const roll = nextFloat(r);
      if (roll < 0.5) {
        const time = nextInt(r, 0, 500);
        model.push({ id: q.push('IO_COMPLETED', time), time });
      } else if (roll < 0.75 && model.length) {
        const [gone] = model.splice(nextInt(r, 0, model.length - 1), 1);
        expect(q.cancel(gone.id)).toBe(true);
        expect(q.cancel(gone.id)).toBe(false);
      } else {
        model.sort((a, b) => a.time - b.time || a.id - b.id);
        expect(q.pop()?.id).toBe(model.shift()?.id);
      }
      expect(q.size).toBe(model.length);
    }
  });

  it('does not count background events as work', () => {
    const q = new EventQueue(createEventQueue());
    q.push('METRICS_SAMPLED', 1, { background: true });
    expect(q.hasForegroundWork()).toBe(false);
    const id = q.push('IO_COMPLETED', 2);
    expect(q.hasForegroundWork()).toBe(true);
    q.cancel(id);
    expect(q.hasForegroundWork()).toBe(false);
  });
});

it('the generator is reproducible and roughly uniform', () => {
  const take = (seed: number) => {
    const r = createRng(seed);
    return Array.from({ length: 5 }, () => nextFloat(r));
  };
  expect(take(1)).toEqual(take(1));
  expect(take(1)).not.toEqual(take(2));
  const r = createRng(3);
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < 40_000; i++) counts[nextInt(r, 0, 3)]++;
  for (const c of counts) expect(Math.abs(c - 10_000)).toBeLessThan(400);
});

it('configuration is validated', () => {
  expect(() => makeConfig({ quantum: 0 })).toThrow();
  expect(() => makeConfig({ frames: 4, kernelFrames: 4 })).toThrow();
  expect(() => makeConfig({ scheduler: 'nope' as never })).toThrow();
  expect(makeConfig({ cylinders: 100, initialHead: 500 }).initialHead).toBe(99);
});

it('TERMINATED is final and RUNNING is only reachable from READY', () => {
  expect(TRANSITIONS.TERMINATED).toEqual([]);
  expect(
    Object.entries(TRANSITIONS)
      .filter(([, to]) => to.includes('RUNNING'))
      .map(([f]) => f),
  ).toEqual(['READY']);
});

describe('primitives', () => {
  it('mutex hands off in FIFO order and rejects foreign release', () => {
    const m = createMutex('m');
    expect(mutexAcquire(m, 1)).toBe('acquired');
    expect(mutexAcquire(m, 2)).toBe('blocked');
    expect(mutexAcquire(m, 3)).toBe('blocked');
    expect(() => mutexRelease(m, 2)).toThrow();
    expect(mutexRelease(m, 1)).toBe(2);
    expect(m.owner).toBe(2);
    expect(mutexAcquire(m, 2)).toBe('self-deadlock');
  });
  it('semaphore hands permits to waiters without going through the count', () => {
    const s = createSemaphore('s', 1);
    expect(semWait(s, 1)).toBe('acquired');
    expect(semWait(s, 2)).toBe('blocked');
    expect(semSignal(s)).toBe(2);
    expect(s.value).toBe(0);
    expect(semSignal(s)).toBeNull();
    expect(s.value).toBe(1);
    expect(() => createSemaphore('x', -1)).toThrow();
  });
});

describe('virtual file system', () => {
  const make = (blocks = 32) => {
    const fs = createFs(blocks, 16);
    return { fs, v: new VirtualFileSystem(fs) };
  };
  it('normalises paths', () => {
    expect(normalizePath('../a/./b//c', '/x/y')).toBe('/x/a/b/c');
    expect(normalizePath('../../..', '/x')).toBe('/');
  });
  it('creates, writes, moves and deletes', () => {
    const { v } = make();
    v.create('/d', 'dir', 0, 'indexed');
    const f = v.create('/d/a.txt', 'file', 0, 'indexed');
    v.write(f.id, 'hello world, this is text', 5, 'indexed');
    expect(f.extent.blocks).toHaveLength(2);
    expect(v.usedBlocks()).toBe(3);
    v.rename('/d/a.txt', '/b.txt', 6);
    expect(v.getFile('/b.txt').content).toMatch(/^hello/);
    expect(() => v.rename('/d', '/d/e', 7)).toThrow(/into itself/);
    v.create('/d/x', 'file', 0, 'indexed');
    expect(() => v.remove('/d')).toThrow(/not empty/);
    v.remove('/d', true);
    v.remove('/b.txt');
    expect(v.usedBlocks()).toBe(0);
  });
  it('a write that does not fit leaves the old contents alone', () => {
    const { v } = make(4);
    const f = v.create('/a', 'file', 0, 'linked');
    v.write(f.id, 'x'.repeat(40), 0, 'linked');
    expect(() => v.write(f.id, 'y'.repeat(100), 0, 'linked')).toThrow(
      /disk full/,
    );
    expect(f.content).toBe('x'.repeat(40));
    expect(v.usedBlocks()).toBe(3);
  });
  it('counts UTF-8 bytes, honours read-only, and treats odd names as data', () => {
    const { v } = make();
    // this would change the prototype instead of adding an entry
    expect(() => v.create('/__proto__', 'file', 0, 'linked')).toThrow(
      /not a valid name/,
    );
    const f = v.create('/toString', 'file', 0, 'linked');
    expect(v.get('/toString').id).toBe(f.id);
    v.write(f.id, 'नमस्ते', 0, 'linked');
    expect(f.size).toBe(18);
    expect(v.lookup('/constructor')).toBeNull();
    f.writable = false;
    expect(() => v.write(f.id, 'x', 0, 'linked')).toThrow(/read-only/);
  });
  it('round-trips through an image', () => {
    const { fs, v } = make();
    v.create('/a', 'dir', 0, 'linked');
    v.write(v.create('/a/f', 'file', 0, 'linked').id, 'data', 0, 'linked');
    const other = createFs(32, 16);
    expect(importImage(other, exportImage(fs), 'contiguous')).toEqual([]);
    expect(exportImage(other)).toEqual(exportImage(fs));
  });
});

it('tokenises quotes and flags', () => {
  expect(tokenize('write a.txt "two words" \'x y\' ""')).toEqual({
    words: ['write', 'a.txt', 'two words', 'x y', ''],
    redirect: null,
  });
  expect(() => tokenize('echo "oops')).toThrow(/closing/);
  expect(
    parseArgs(['ed', '--burst', '12', '--io', '--disk', 'x'], ['disk']),
  ).toEqual({
    positional: ['ed', 'x'],
    flags: { burst: '12', io: true, disk: true },
  });
});

describe('calculator', () => {
  it.each([
    ['1+2*3', 7],
    ['(1+2)*3', 9],
    ['2^3^2', 512],
    ['-2^2', -4],
    ['10/4', 2.5],
    ['7%4', 3],
    ['sqrt(16)+log2(8)', 7],
    ['.5*4', 2],
    ['1.5e3', 1500],
    ['2^-1', 0.5],
    ['3×4÷2−1', 5],
  ])('%s = %d', (e, v) => {
    expect(evaluate(e)).toBeCloseTo(v, 12);
  });
  it.each([
    '1/0',
    '2+',
    '(1',
    'alert(1)',
    '1 2',
    '',
    'constructor',
    'sqrt(-1)',
  ])('rejects %s', (e) => {
    expect(() => evaluate(e)).toThrow();
  });
});
