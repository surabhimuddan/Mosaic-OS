import { beforeEach, describe, expect, it } from 'vitest';
import type { Instr } from '../../src/kernel/core/types';
import { deadlockPair } from '../../src/kernel/shell/Shell';
import { savedRunSchema } from '../../src/storage/schemas';
import { BASE_RATE, KernelHost, MAX_SPEED } from '../../src/workers/KernelHost';
import type { HostApi, HostMessage, HostMethod, HostRequest, HostUpdate } from '../../src/workers/protocol';

/** The host with a hand-cranked clock: no worker, no real time. */
function rig() {
  let now = 0;
  const messages: HostMessage[] = [];
  const host = new KernelHost(
    (m) => messages.push(structuredClone(m)),
    () => now,
  );
  let id = 0;
  const call = <M extends HostMethod>(method: M, args: HostApi[M]['args']): HostApi[M]['result'] => {
    host.handle({ id: ++id, method, args } as HostRequest);
    const r = messages.find((m) => m.kind === 'response' && m.id === id);
    if (r?.kind !== 'response') throw new Error('no response');
    if (!r.ok) throw new Error(r.error);
    return r.value as HostApi[M]['result'];
  };
  const pass = (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      now += 50;
      host.tick();
    }
  };
  const updates = () => messages.filter((m): m is HostUpdate => m.kind === 'update');
  return { call, pass, updates, last: () => updates().at(-1)! };
}
const work = (ms: number): Instr[] => [{ op: 'COMPUTE', ms }];

describe('the kernel host', () => {
  let h: ReturnType<typeof rig>;
  beforeEach(() => {
    h = rig();
    h.call('boot', { config: { seed: 3 } });
  });

  it('ties virtual time to real time by the chosen speed', () => {
    h.call('command', { command: { type: 'spawn', spec: { name: 'a', program: work(10_000) } } });
    h.call('play', { playing: true });
    h.pass(1000);
    expect(h.last().view.now).toBe(BASE_RATE);
    h.call('speed', { speed: 5 });
    h.pass(1000);
    expect(h.last().view.now).toBe(6 * BASE_RATE);
    h.call('play', { playing: false });
    h.pass(1000);
    expect(h.last().view.now).toBe(6 * BASE_RATE);
    expect(() => h.call('speed', { speed: -1 })).toThrow('invalid speed');
  });

  it('runs the same history whatever the speed', () => {
    const at = (speed: number) => {
      const r = rig();
      r.call('boot', { config: { seed: 9, frames: 6 } });
      for (const [n, name] of ['a', 'b', 'c'].entries())
        r.call('command', {
          command: {
            type: 'spawn',
            spec: { name, pages: 4, program: [...work(9 + n), { op: 'MEM', addr: 2048 }, ...work(5)] },
          },
        });
      r.call('speed', { speed });
      r.call('play', { playing: true });
      r.pass(speed === MAX_SPEED ? 500 : 8000);
      return r.updates().flatMap((u) => u.log.map((e) => `${e.time} ${e.type} ${e.message}`));
    };
    const slow = at(1);
    const fast = at(MAX_SPEED);
    expect(slow.length).toBeGreaterThan(30);
    const n = Math.min(slow.length, fast.length);
    expect(fast.slice(0, n)).toEqual(slow.slice(0, n));
  });

  it('sends each log entry once', () => {
    h.call('command', { command: { type: 'spawn', spec: { name: 'a', program: work(80) } } });
    h.call('play', { playing: true });
    h.pass(6000);
    const ids = h.updates().flatMap((u) => u.log.map((e) => e.seq));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
  });

  it('peeks at the past without disturbing the present', () => {
    h.call('command', { command: { type: 'spawn', spec: { name: 'a', program: work(12) } } });
    h.call('play', { playing: true });
    h.pass(2000);
    h.call('play', { playing: false });
    const before = h.last().view;
    const p = h.call('peek', { step: 2 });
    expect(p.view.step).toBe(2);
    expect(p.view.now).toBeLessThan(before.now);
    expect(p.diff.length).toBeGreaterThan(0);
    h.call('stepEvent', {});
    expect(h.last().view.step).toBeGreaterThanOrEqual(before.step);
  });

  it('saves a run that survives JSON and validation, and restores it exactly', () => {
    for (const spec of deadlockPair()) h.call('command', { command: { type: 'spawn', spec } });
    h.call('play', { playing: true });
    h.pass(3000);
    const saved = h.call('save', { name: 'stuck' });
    const copy = savedRunSchema.parse(JSON.parse(JSON.stringify(saved)));
    const other = rig();
    expect(other.call('restore', { run: copy })).toEqual({ exact: true });
    expect(h.last().view.deadlock).toHaveLength(2);
    expect(other.last().view.deadlock).toEqual(h.last().view.deadlock);
    expect(other.last().reset).toBe(true);
    expect(other.call('restore', { run: { ...copy, fingerprint: 'nonsense' } })).toEqual({ exact: false });
  });

  it('branches from the past into an independent machine', () => {
    h.call('command', { command: { type: 'spawn', spec: { name: 'a', program: work(30) } } });
    h.call('play', { playing: true });
    h.pass(3000);
    const epoch = h.last().epoch;
    h.call('branch', { step: 3 });
    expect(h.last()).toMatchObject({ epoch: epoch + 1, reset: true, playing: false });
    expect(h.last().view.step).toBe(3);
  });

  it('runs terminal lines, reads files and reports errors as answers', () => {
    const line = (l: string) =>
      h.call('shell', { term: 't', pid: 0, line: l, date: 'today' }).output.join('\n');
    line('echo hello > /note.txt');
    expect(h.call('readFile', { path: '/note.txt' })).toBe('hello');
    expect(h.last().fs?.some((f) => f.path === '/note.txt')).toBe(true);
    expect(h.call('image', {}).files).toContainEqual({ path: '/note.txt', content: 'hello' });
    expect(() => h.call('readFile', { path: '/missing' })).toThrow(/missing/);
    expect(h.call('invariants', {}).every((i) => i.violations.length === 0)).toBe(true);
  });

  it('a failed boot leaves the running machine alone', () => {
    const epoch = h.last().epoch;
    expect(() => h.call('boot', { config: { frames: -5 } })).toThrow();
    h.call('stepEvent', {});
    expect(h.last().epoch).toBe(epoch);
  });
});
