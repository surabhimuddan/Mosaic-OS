import { beforeEach, describe, expect, it } from 'vitest';
import { Kernel } from '../../src/kernel/core/Kernel';
import { DESKTOP_CONFIG, makeConfig } from '../../src/kernel/core/SystemConfig';
import type { Instr } from '../../src/kernel/core/types';
import { EXPLAINABLE, explain } from '../../src/kernel/debugging/Explain';
import { assertInvariants } from '../../src/kernel/debugging/Invariants';
import { Session } from '../../src/kernel/debugging/Session';
import { buildView, diffViews } from '../../src/kernel/debugging/View';
import { Shell, deadlockPair } from '../../src/kernel/shell/Shell';

const types = (k: Kernel) => k.rec.log.items.map((e) => e.type);
const spawn = (k: Kernel, name: string, program: Instr[], extra = {}) => {
  const r = k.dispatch({ type: 'spawn', spec: { name, program, ...extra } });
  if (!r.ok) throw new Error(r.error);
  return r.pid!;
};
const drain = (k: Kernel) => {
  while (k.queue.hasForegroundWork()) {
    k.step();
    assertInvariants(k.s);
  }
};

describe('subsystems working together', () => {
  it('a page fault blocks, does disk I/O, wakes the process and retries the same instruction', () => {
    const k = new Kernel({ frames: 4 });
    const pid = spawn(
      k,
      'A',
      [
        { op: 'MEM', addr: 2048 },
        { op: 'COMPUTE', ms: 2 },
      ],
      { pages: 4 },
    );
    spawn(k, 'B', [{ op: 'COMPUTE', ms: 5 }]);
    drain(k);
    const mine = k.rec.log.items
      .filter((e) => e.pid === pid || e.type === 'INTERRUPT_HANDLED')
      .map((e) => e.type);
    const order = [
      'PAGE_FAULT',
      'PROCESS_BLOCKED',
      'IO_STARTED',
      'INTERRUPT_HANDLED',
      'PAGE_LOADED',
      'PROCESS_READY',
      'PROCESS_DISPATCHED',
      'TLB_MISS',
    ] as const;
    let at = mine.indexOf('PAGE_FAULT') - 1;
    for (const t of order) {
      at = mine.indexOf(t, at + 1);
      expect(at, t).toBeGreaterThan(-1);
    }
    expect(k.proc(pid)).toMatchObject({ pageFaults: 1, memoryRefs: 1 });
    // B ran while A waited for the disk
    expect(
      k.rec.gantt.items.filter((g) => g.kind === 'run').map((g) => g.name),
    ).toEqual(['B', 'A']);
  });

  it('dirty victims cost a write-back before the read', () => {
    const k = new Kernel({ frames: 1, tlbEntries: 0 });
    spawn(
      k,
      'A',
      [
        { op: 'MEM', addr: 0, write: true },
        { op: 'MEM', addr: 1024 },
        { op: 'MEM', addr: 0 },
      ],
      { pages: 2 },
    );
    drain(k);
    expect(k.s.counters).toMatchObject({
      pageFaults: 3,
      evictions: 2,
      dirtyEvictions: 1,
    });
    expect(k.s.disk.served).toBe(4);
  });

  it('many processes on one frame make progress instead of stealing it from each other', () => {
    const k = new Kernel({ frames: 1, quantum: 1 });
    for (let i = 0; i < 4; i++)
      spawn(
        k,
        `P${i}`,
        Array.from(
          { length: 6 },
          (_, j) => ({ op: 'MEM', addr: (j % 2) * 1024, write: true }) as Instr,
        ),
        { pages: 2 },
      );
    drain(k);
    expect(k.s.counters.completed).toBe(4);
  });

  it('termination returns frames, slots, locks and files, and wakes the next lock owner', () => {
    const k = new Kernel({ frames: 8 });
    const a = spawn(
      k,
      'A',
      [
        { op: 'MEM', addr: 0 },
        { op: 'ACQUIRE', name: 'L' },
        { op: 'OPEN', path: '/f', create: true },
        { op: 'SLEEP', ms: 1000 },
      ],
      { pages: 3 },
    );
    const b = spawn(k, 'B', [
      { op: 'SLEEP', ms: 50 },
      { op: 'ACQUIRE', name: 'L' },
      { op: 'RELEASE', name: 'L' },
    ]);
    k.advanceTo(100);
    expect(k.thread(k.proc(b).threads[0]).wait?.reason).toBe('mutex');
    k.dispatch({ type: 'kill', pid: a });
    assertInvariants(k.s);
    drain(k);
    expect(k.proc(b).terminationReason).toBe('finished its program');
    expect(k.s.memory.frames.every((f) => f.pid === null)).toBe(true);
  });

  it('refuses a process larger than the backing store and kills out-of-range references', () => {
    const k = new Kernel({ swapSlots: 4 });
    expect(
      k.dispatch({
        type: 'spawn',
        spec: { name: 'big', program: [], pages: 5 },
      }),
    ).toMatchObject({
      ok: false,
    });
    expect(k.s.processes.size).toBe(0);
    const pid = spawn(k, 'wild', [{ op: 'MEM', addr: 999999 }], { pages: 1 });
    drain(k);
    expect(k.proc(pid).terminationReason).toMatch(/segmentation fault/);
  });

  it('fork() doubles the processes and wait() reaps children', () => {
    const k = new Kernel();
    spawn(k, 'f', [
      { op: 'FORK' },
      { op: 'FORK' },
      { op: 'FORK' },
      { op: 'COMPUTE', ms: 1 },
    ]);
    drain(k);
    expect(k.s.counters.created).toBe(8);
    const p = new Kernel();
    const parent = spawn(p, 'p', [
      { op: 'FORK', child: [{ op: 'COMPUTE', ms: 5 }] },
      { op: 'WAIT_CHILD' },
      { op: 'COMPUTE', ms: 1 },
      { op: 'WAIT_CHILD' },
    ]);
    drain(p);
    expect(p.thread(p.proc(parent).threads[0]).regs).toMatchObject({
      fork: 2,
      wait: -1,
    });
    expect(p.proc(2).reaped).toBe(true);
  });

  it('a child that exits first stays a zombie until its parent waits', () => {
    const k = new Kernel();
    spawn(k, 'p', [
      { op: 'FORK', child: [{ op: 'COMPUTE', ms: 1 }] },
      { op: 'SLEEP', ms: 20 },
      { op: 'WAIT_CHILD' },
    ]);
    k.advanceTo(10);
    expect(k.proc(2)).toMatchObject({ completedAt: 1, reaped: false });
    k.dispatch({ type: 'reap' });
    expect(k.s.processes.has(2)).toBe(true);
    drain(k);
    expect(k.proc(2).reaped).toBe(true);
  });

  it('suspension moves READY and WAITING processes sideways and resume restores them', () => {
    const k = new Kernel();
    const a = spawn(k, 'A', [
      { op: 'IO', ms: 10 },
      { op: 'COMPUTE', ms: 1 },
    ]);
    k.advanceTo(2);
    k.dispatch({ type: 'suspend', pid: a });
    const t = k.thread(k.proc(a).threads[0]);
    expect(t.state).toBe('SUSPENDED_WAITING');
    k.advanceTo(15);
    expect(t.state).toBe('SUSPENDED_READY');
    k.advanceTo(30);
    expect(t.cpuTime).toBe(0);
    k.dispatch({ type: 'resume', pid: a });
    drain(k);
    expect(t).toMatchObject({
      state: 'TERMINATED',
      suspendedTime: 28,
      blockedTime: 2,
      cpuTime: 1,
    });
  });

  it('a shared counter loses updates between kernel threads unless a mutex protects it', () => {
    const run = (locked: boolean) => {
      const k = new Kernel({ scheduler: 'rr', quantum: 1 });
      const inc: Instr[] = [
        { op: 'READ_SHARED', name: 'x', reg: 'r' },
        { op: 'ADD', reg: 'r', value: 1 },
        { op: 'WRITE_SHARED', name: 'x', reg: 'r' },
      ];
      const body: Instr[] = Array.from({ length: 5 }, () =>
        locked
          ? [
              { op: 'ACQUIRE', name: 'm' } as Instr,
              ...inc,
              { op: 'RELEASE', name: 'm' } as Instr,
            ]
          : inc,
      ).flat();
      spawn(k, 'counter', body, { threads: [body] });
      drain(k);
      return k.s.shared.get('x');
    };
    expect(run(true)).toBe(10);
    expect(run(false)).toBeLessThan(10);
  });

  it('bounded channels block a fast sender and keep order', () => {
    const k = new Kernel();
    k.dispatch({ type: 'channel', name: 'c', capacity: 1 });
    spawn(
      k,
      'S',
      [1, 2, 3].map((n) => ({ op: 'SEND', channel: 'c', data: `m${n}` })),
    );
    spawn(
      k,
      'R',
      [1, 2, 3].flatMap(() => [
        { op: 'COMPUTE', ms: 5 } as Instr,
        { op: 'RECV', channel: 'c' } as Instr,
      ]),
    );
    drain(k);
    expect(
      k.rec.log.items
        .filter((e) => e.type === 'MESSAGE_RECEIVED')
        .map((e) => e.data!.data),
    ).toEqual(['m1', 'm2', 'm3']);
    expect(
      k.rec.log.items.some(
        (e) => e.type === 'PROCESS_BLOCKED' && e.data!.reason === 'send',
      ),
    ).toBe(true);
  });

  it('detects a real deadlock and recovers by terminating the cheapest victim', () => {
    const k = new Kernel();
    for (const spec of deadlockPair()) k.dispatch({ type: 'spawn', spec });
    k.advanceTo(100);
    expect(types(k)).toContain('DEADLOCK_DETECTED');
    expect(buildView(k).deadlock).toHaveLength(2);
    expect(k.dispatch({ type: 'recoverDeadlock' }).ok).toBe(true);
    drain(k);
    expect(
      [...k.s.processes.values()].filter(
        (p) => p.terminationReason === 'finished its program',
      ),
    ).toHaveLength(1);
    expect(k.dispatch({ type: 'recoverDeadlock' }).ok).toBe(false);
  });

  it('a file write goes system call → allocation → disk → interrupt → ready', () => {
    const k = new Kernel({ fileAllocation: 'linked' });
    const pid = spawn(k, 'ed', [
      { op: 'OPEN', path: '/n.txt', create: true },
      { op: 'WRITE', content: 'z'.repeat(600) },
      { op: 'CLOSE' },
    ]);
    drain(k);
    const t = types(k);
    const seq = [
      'FILE_OPENED',
      'FILE_WRITTEN',
      'SYSTEM_CALL',
      'IO_REQUESTED',
      'PROCESS_BLOCKED',
      'IO_STARTED',
      'INTERRUPT_HANDLED',
      'FILE_CLOSED',
    ] as const;
    let at = -1;
    for (const x of seq)
      expect((at = t.indexOf(x, at + 1)), x).toBeGreaterThan(-1);
    expect(k.s.disk.served).toBe(3);
    expect(k.proc(pid).openFiles).toEqual([]);
  });

  it('app input wakes a waiting process, and early input is not lost', () => {
    const k = new Kernel();
    const pid = spawn(k, 'app', [
      { op: 'COMPUTE', ms: 5 },
      { op: 'WAIT_INPUT' },
    ]);
    k.dispatch({ type: 'input', pid, work: [{ op: 'COMPUTE', ms: 2 }] });
    k.advanceTo(50);
    const t = k.thread(k.proc(pid).threads[0]);
    expect(t.cpuTime).toBe(7);
    k.dispatch({ type: 'input', pid, work: [{ op: 'COMPUTE', ms: 3 }] });
    k.advanceTo(100);
    expect(t).toMatchObject({ cpuTime: 10, state: 'WAITING' });
  });

  it('boot-only settings are refused while running', () => {
    const k = new Kernel();
    expect(
      k.dispatch({ type: 'configure', patch: { pageSize: 2048 } }),
    ).toMatchObject({ ok: false });
    expect(k.dispatch({ type: 'configure', patch: { quantum: 7 } }).ok).toBe(
      true,
    );
  });
});

describe('explanations and views', () => {
  it('quote the actual numbers behind a decision', () => {
    const k = new Kernel({ scheduler: 'srtf' });
    spawn(k, 'long', [{ op: 'COMPUTE', ms: 8 }]);
    spawn(k, 'short', [{ op: 'COMPUTE', ms: 2 }]);
    drain(k);
    const e = k.rec.log.items.find((x) => x.type === 'PROCESS_DISPATCHED')!;
    const x = explain(e, k.s.config);
    expect(x.question).toBe('Why was short (P2) selected?');
    expect(x.calculation).toContain('2 ms remaining');
    expect(x.calculation).toContain('8 ms remaining');
  });

  it('never throw or print "undefined", for every event of a busy run', () => {
    const s = new Session(
      makeConfig({ ...DESKTOP_CONFIG, frames: 10, kernelFrames: 1 }),
    );
    const sh = new Shell(s, () => 1);
    for (const c of [
      'spawn a --burst 40 --memory 8 --io',
      'spawn b --burst 30 --memory 8 --disk --io 5',
      'deadlock create',
      'fork 2',
      'scheduler mlfq',
    ])
      sh.exec(c);
    s.run();
    const seen = new Set<string>();
    for (const e of s.kernel.rec.log.items) {
      const text = JSON.stringify(explain(e, s.kernel.s.config));
      expect(text, e.type).not.toMatch(/undefined|NaN|\[object/);
      if (EXPLAINABLE.has(e.type)) seen.add(e.type);
    }
    expect(seen.size).toBeGreaterThan(14);
  });

  it('diffs name what changed between two steps', () => {
    const s = new Session({});
    s.dispatch({
      type: 'spawn',
      spec: { name: 'x', program: [{ op: 'COMPUTE', ms: 3 }] },
    });
    const before = buildView(new Kernel(s.stateAt(0)));
    s.run();
    const after = buildView(s.kernel);
    expect(diffViews(before, after)).toContain(
      'x (P1): NEW changed to TERMINATED',
    );
  });

  it('a branch is independent of the run it came from', () => {
    const s = new Session({});
    s.dispatch({
      type: 'spawn',
      spec: {
        name: 'x',
        program: [
          { op: 'COMPUTE', ms: 3 },
          { op: 'IO', ms: 4 },
          { op: 'COMPUTE', ms: 3 },
        ],
      },
    });
    s.run();
    const step = s.step;
    const b = s.branch(4);
    b.dispatch({ type: 'kill', pid: 1 });
    expect(b.kernel.proc(1).terminationReason).toMatch(/killed/);
    expect(s.step).toBe(step);
    expect(s.kernel.proc(1).terminationReason).toBe('finished its program');
  });
});

describe('terminal', () => {
  let s: Session;
  let sh: Shell;
  const run = (line: string) => sh.exec(line).output.join('\n');
  beforeEach(() => {
    s = new Session({ frames: 16, init: true });
    sh = new Shell(
      s,
      () => 1,
      () => 'today',
    );
    run('mkdir /home');
  });

  it('drives the same kernel as the desktop', () => {
    expect(run('spawn compiler --burst 24 --priority 2 --memory 6')).toBe(
      'P2 compiler created',
    );
    expect(s.kernel.proc(2)).toMatchObject({
      priority: 2,
      pages: 6,
      burstTotal: 24,
    });
    run('scheduler rr');
    run('quantum 3');
    expect(s.kernel.s.config).toMatchObject({ scheduler: 'rr', quantum: 3 });
    s.run();
    expect(run('ps -a')).toMatch(/compiler\s+TERMINATED/);
    expect(run('trace 2')).toMatch(/PROCESS_TERMINATED/);
    expect(run('free')).toMatch(/total\s+16/);
  });

  it('works on virtual files with a current directory', () => {
    run('cd /home');
    expect(run('write notes.txt "round robin is fair"')).toMatch(/^19 bytes/);
    expect(run('cat notes.txt')).toBe('round robin is fair');
    run('mkdir a');
    run('mv notes.txt a/n.txt');
    expect(run('ls a')).toBe('n.txt');
    expect(run('rm a')).toMatch(/not empty/);
    run('rm -r a');
    expect(run('ls')).toBe('(empty)');
    run('touch ro');
    run('chmod -w ro');
    expect(run('write ro x')).toMatch(/read-only/);
  });

  it('has friendly errors and no way to run host code', () => {
    expect(run('spwn x')).toMatch(/Did you mean "spawn"/);
    expect(run('kill 99')).toMatch(/no process/);
    expect(run('kill 1')).toMatch(/system processes/);
    expect(run('quantum zero')).toMatch(/whole number/);
    expect(run('constructor')).toMatch(/not found/);
    expect(run('pages policy optimal')).toMatch(/future/);
    expect(run('echo $(rm -rf /) `id`')).toBe('$(rm -rf /) `id`');
  });

  it('every command answers without crashing', () => {
    for (const c of sh.commandNames) {
      const r = sh.exec(c);
      expect(r.output.join(' '), c).not.toMatch(/undefined|NaN|TypeError/);
      expect(run(`help ${c}`)).toMatch(/^usage/);
    }
  });

  it('stages, reports and recovers from a deadlock', () => {
    run('deadlock create');
    s.run();
    expect(run('deadlock')).toMatch(/^DEADLOCK/);
    expect(run('resources')).toMatch(/held by alice/);
    run('deadlock recover');
    expect(run('deadlock')).toMatch(/no deadlock/);
  });
});
