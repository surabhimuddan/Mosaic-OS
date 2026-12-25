import { createMutex, mutexAcquire, mutexRelease, type MutexState } from './Mutex';
import { createSemaphore, semSignal, semWait, type SemaphoreState } from './Semaphore';
import { findWaitCycle } from '../deadlock/WaitForGraph';

/**
 * A tiny virtual machine for studying interleavings. Each instruction is one atomic step, any thread
 * may run at any step, and memory is sequentially consistent. Programs are written by us, in code; the
 * user chooses only the schedule, so nothing supplied by the user is ever executed.
 */
export type Regs = Record<string, number>;
export type Region = 'entry' | 'critical' | 'exit' | 'remainder';

type Op =
  | { k: 'read'; v: string; r: string }
  | { k: 'write'; v: string; f: (r: Regs) => number }
  | { k: 'calc'; r: string; f: (r: Regs) => number }
  | { k: 'branch'; f: (r: Regs) => boolean; to: string }
  | { k: 'jump'; to: string }
  | { k: 'lock'; m: string }
  | { k: 'unlock'; m: string }
  | { k: 'wait'; s: string }
  | { k: 'signal'; s: string }
  | { k: 'cwait'; c: string; m: string }
  | { k: 'csignal'; c: string; all: boolean }
  | { k: 'put'; b: string; f: (r: Regs) => number }
  | { k: 'take'; b: string; r: string }
  | { k: 'work'; tag?: string };

export type VmInstr = Op & { text: string; region: Region; label?: string };

/** Program builders. `text` is the pseudocode line shown to the student. */
export const read = (v: string, r: string, text = `${r} = ${v}`): Op & { text: string } => ({
  k: 'read',
  v,
  r,
  text,
});
export const write = (v: string, f: (r: Regs) => number, text: string): Op & { text: string } => ({
  k: 'write',
  v,
  f,
  text,
});
export const calc = (r: string, f: (r: Regs) => number, text: string): Op & { text: string } => ({
  k: 'calc',
  r,
  f,
  text,
});
export const branch = (f: (r: Regs) => boolean, to: string, text: string): Op & { text: string } => ({
  k: 'branch',
  f,
  to,
  text,
});
export const jump = (to: string, text = `goto ${to}`): Op & { text: string } => ({ k: 'jump', to, text });
export const lock = (m: string): Op & { text: string } => ({ k: 'lock', m, text: `lock(${m})` });
export const unlock = (m: string): Op & { text: string } => ({ k: 'unlock', m, text: `unlock(${m})` });
export const wait = (s: string): Op & { text: string } => ({ k: 'wait', s, text: `wait(${s})` });
export const signal = (s: string): Op & { text: string } => ({ k: 'signal', s, text: `signal(${s})` });
export const cwait = (c: string, m: string): Op & { text: string } => ({
  k: 'cwait',
  c,
  m,
  text: `${c}.wait()`,
});
export const csignal = (c: string, all = false): Op & { text: string } => ({
  k: 'csignal',
  c,
  all,
  text: `${c}.${all ? 'broadcast' : 'signal'}()`,
});
export const put = (b: string, f: (r: Regs) => number, text: string): Op & { text: string } => ({
  k: 'put',
  b,
  f,
  text,
});
export const take = (b: string, r: string, text: string): Op & { text: string } => ({
  k: 'take',
  b,
  r,
  text,
});
export const work = (text: string, tag?: string): Op & { text: string } => ({ k: 'work', text, tag });

/** Tag instructions with the part of the critical-section protocol they belong to. */
export const region = (name: Region, ops: (Op & { text: string; label?: string })[]): VmInstr[] =>
  ops.map((o) => ({ ...o, region: name }));
export const at = <T extends { text: string }>(label: string, op: T): T & { label: string } => ({
  ...op,
  label,
});

export interface VmProblem {
  id: string;
  threads: { name: string; program: VmInstr[] }[];
  shared: Record<string, number>;
  mutexes?: string[];
  semaphores?: Record<string, number>;
  conditions?: string[];
  buffers?: Record<string, number>;
  /** Checked after every step. Return a message when violated. */
  invariants: { name: string; check: (s: VmState, p: VmProblem) => string | null }[];
  /** Summarises a finished run, e.g. "counter = 2". */
  outcome: (s: VmState) => string;
  /** The outcome a correct program must always produce. */
  expected?: string;
}

export interface VmThread {
  pc: number;
  regs: Regs;
  status: 'ready' | 'blocked' | 'done';
  on: string | null;
  /** Steps taken by others while this thread was blocked or passed over. */
  waited: number;
}

export interface VmState {
  step: number;
  threads: VmThread[];
  shared: Record<string, number>;
  mutexes: Record<string, MutexState>;
  semaphores: Record<string, SemaphoreState>;
  conditions: Record<string, number[]>;
  buffers: Record<string, { capacity: number; items: number[] }>;
  last: { thread: number; text: string; effect: string } | null;
  violation: string | null;
}

export function createVm(p: VmProblem): VmState {
  return {
    step: 0,
    threads: p.threads.map(() => ({ pc: 0, regs: {}, status: 'ready', on: null, waited: 0 })),
    shared: { ...p.shared },
    mutexes: Object.fromEntries((p.mutexes ?? []).map((m) => [m, createMutex(m)])),
    semaphores: Object.fromEntries(
      Object.entries(p.semaphores ?? {}).map(([n, v]) => [n, createSemaphore(n, v)]),
    ),
    conditions: Object.fromEntries((p.conditions ?? []).map((c) => [c, []])),
    buffers: Object.fromEntries(
      Object.entries(p.buffers ?? {}).map(([n, capacity]) => [n, { capacity, items: [] }]),
    ),
    last: null,
    violation: null,
  };
}

export const runnable = (s: VmState): number[] =>
  s.threads.flatMap((t, i) => (t.status === 'ready' ? [i] : []));
export const finished = (s: VmState): boolean => s.threads.every((t) => t.status === 'done');
/** Nothing can run but somebody is still waiting. */
export const stuck = (s: VmState): boolean => !finished(s) && runnable(s).length === 0;

/** The region a thread is in: that of its next instruction, or of the one it is still blocked in. */
export function regionOf(p: VmProblem, s: VmState, i: number): Region | null {
  const t = s.threads[i];
  if (t.status === 'done') return null;
  return p.threads[i].program[t.status === 'blocked' ? t.pc - 1 : t.pc]?.region ?? null;
}

/** Execute one instruction of thread `i`. Returns a new state; the input is not modified. */
export function stepVm(p: VmProblem, prev: VmState, i: number): VmState {
  if (prev.threads[i]?.status !== 'ready') throw new Error(`${p.threads[i]?.name ?? i} cannot run`);
  const s = structuredClone(prev);
  const t = s.threads[i];
  const program = p.threads[i].program;
  const ins = program[t.pc];
  const goto = (l: string) => {
    const k = program.findIndex((x) => x.label === l);
    if (k < 0) throw new Error(`no label ${l}`);
    t.pc = k;
  };
  const settle = (id: number) => {
    const u = s.threads[id];
    u.status = u.pc >= p.threads[id].program.length ? 'done' : 'ready';
    u.on = null;
  };
  const wake = (id: number | null) => {
    if (id !== null) settle(id);
  };
  const block = (on: string) => {
    t.status = 'blocked';
    t.on = on;
  };
  let effect = '';
  t.pc++; // the next instruction; jumps overwrite it, and a blocked thread resumes after its wait
  switch (ins.k) {
    case 'read':
      t.regs[ins.r] = s.shared[ins.v];
      effect = `${ins.r} is now ${s.shared[ins.v]}`;
      break;
    case 'write': {
      const old = s.shared[ins.v];
      s.shared[ins.v] = ins.f(t.regs);
      effect = `${ins.v}: ${old} → ${s.shared[ins.v]}`;
      break;
    }
    case 'calc':
      t.regs[ins.r] = ins.f(t.regs);
      effect = `${ins.r} is now ${t.regs[ins.r]}`;
      break;
    case 'branch':
      if (ins.f(t.regs)) {
        goto(ins.to);
        effect = 'condition true';
      } else effect = 'condition false';
      break;
    case 'jump':
      goto(ins.to);
      break;
    case 'lock':
      if (mutexAcquire(s.mutexes[ins.m], i) === 'acquired') effect = `acquired ${ins.m}`;
      else {
        block(ins.m);
        effect = `blocks: ${ins.m} is held by ${p.threads[s.mutexes[ins.m].owner!].name}`;
      }
      break;
    case 'unlock': {
      const next = mutexRelease(s.mutexes[ins.m], i);
      wake(next);
      effect = next === null ? `released ${ins.m}` : `${ins.m} handed to ${p.threads[next].name}`;
      break;
    }
    case 'wait': {
      const x = s.semaphores[ins.s];
      if (semWait(x, i) === 'acquired') effect = `${ins.s}: ${x.value + 1} → ${x.value}`;
      else {
        block(ins.s);
        effect = `blocks: ${ins.s} is 0`;
      }
      break;
    }
    case 'signal': {
      const x = s.semaphores[ins.s];
      const next = semSignal(x);
      wake(next);
      effect =
        next === null ? `${ins.s}: ${x.value - 1} → ${x.value}` : `permit handed to ${p.threads[next].name}`;
      break;
    }
    case 'cwait': {
      // Release the monitor lock and sleep, atomically. The thread owns the lock again when it resumes.
      wake(mutexRelease(s.mutexes[ins.m], i));
      s.conditions[ins.c].push(i);
      block(ins.c);
      effect = `sleeps on ${ins.c}, releasing ${ins.m}`;
      break;
    }
    case 'csignal': {
      // Mesa semantics: a woken thread must re-acquire the lock, so it re-checks its condition in a loop.
      const woken = ins.all ? s.conditions[ins.c].splice(0) : s.conditions[ins.c].splice(0, 1);
      for (const w of woken) {
        const cw = p.threads[w].program[s.threads[w].pc - 1] as Extract<VmInstr, { k: 'cwait' }>;
        if (mutexAcquire(s.mutexes[cw.m], w) === 'acquired') settle(w);
        else s.threads[w].on = cw.m;
      }
      effect = woken.length
        ? `woke ${woken.map((w) => p.threads[w].name).join(', ')}`
        : 'nobody is waiting; the signal is lost';
      break;
    }
    case 'put': {
      const b = s.buffers[ins.b];
      const v = ins.f(t.regs);
      b.items.push(v);
      effect = `put ${v}; ${b.items.length}/${b.capacity} used`;
      break;
    }
    case 'take': {
      const b = s.buffers[ins.b];
      const v = b.items.shift();
      t.regs[ins.r] = v ?? -1;
      effect =
        v === undefined ? 'took from an EMPTY buffer' : `took ${v}; ${b.items.length}/${b.capacity} used`;
      if (v === undefined) s.violation = `${p.threads[i].name} consumed from an empty buffer (underflow)`;
      break;
    }
    case 'work':
      effect = '';
      break;
  }
  if (t.status === 'ready' && t.pc >= program.length) t.status = 'done';
  s.step++;
  s.threads.forEach((u, j) => {
    if (j !== i && u.status !== 'done') u.waited++;
  });
  s.last = { thread: i, text: ins.text, effect };
  for (const b of Object.values(s.buffers))
    if (b.items.length > b.capacity)
      s.violation ??= `buffer holds ${b.items.length} items but has ${b.capacity} slots (overflow)`;
  for (const inv of p.invariants) s.violation ??= inv.check(s, p);
  return s;
}

/** At most one thread may be inside its critical region. */
export const mutualExclusion: VmProblem['invariants'][number] = {
  name: 'Mutual exclusion',
  check: (s, p) => {
    const inside = p.threads.flatMap((t, i) => (regionOf(p, s, i) === 'critical' ? [t.name] : []));
    return inside.length > 1 ? `${inside.join(' and ')} are both in the critical section` : null;
  },
};

/** Threads in a lock cycle, or null. */
export function lockCycle(s: VmState): number[] | null {
  const edges = Object.values(s.mutexes).flatMap((m) =>
    m.owner === null ? [] : m.waiters.map((w) => ({ from: w, to: m.owner! })),
  );
  return findWaitCycle(edges);
}

export type SchedulePolicy =
  { kind: 'round-robin'; quantum: number } | { kind: 'script'; order: number[] } | { kind: 'sequential' };

/** Run to completion, deadlock, violation or the step limit under a deterministic schedule. */
export function runVm(p: VmProblem, policy: SchedulePolicy, maxSteps = 2000): VmState[] {
  let s = createVm(p);
  const history = [s];
  let cur = 0;
  let used = 0;
  while (s.step < maxSteps && !finished(s) && !stuck(s) && !s.violation) {
    const ok = runnable(s);
    let pick: number;
    if (policy.kind === 'script' && s.step < policy.order.length && ok.includes(policy.order[s.step]))
      pick = policy.order[s.step];
    else if (policy.kind === 'round-robin') {
      if (!ok.includes(cur) || used >= policy.quantum) {
        const n = s.threads.length;
        let next = cur;
        for (let d = 1; d <= n; d++)
          if (ok.includes((cur + d) % n)) {
            next = (cur + d) % n;
            break;
          }
        cur = next;
        used = 0;
      }
      pick = cur;
      used++;
    } else pick = ok[0];
    s = stepVm(p, s, pick);
    history.push(s);
  }
  return history;
}

export interface Exploration {
  states: number;
  complete: boolean;
  /** Distinct terminal outcomes; `schedules` counts interleavings, or null if the program can loop. */
  outcomes: { outcome: string; schedules: bigint | null }[];
  violation: { message: string; schedule: number[] } | null;
  deadlock: { schedule: number[]; blocked: string[] } | null;
  /** Threads can still run, but from here no schedule ever lets everybody finish: they spin forever. */
  livelock: { schedule: number[] } | null;
}

const keyOf = (s: VmState): string =>
  JSON.stringify([
    s.threads.map((t) => [t.pc, t.status, t.regs]),
    s.shared,
    Object.values(s.mutexes).map((m) => [m.owner, m.waiters]),
    Object.values(s.semaphores).map((x) => [x.value, x.waiters]),
    s.conditions,
    s.buffers,
  ]);

/**
 * Exhaustive search of every reachable interleaving (breadth first, so the schedules it reports are
 * shortest). This turns "we did not see a race" into "there is none", for programs this small.
 */
export function explore(p: VmProblem, maxStates = 60_000): Exploration {
  interface Node {
    parent: string | null;
    by: number;
    next: string[];
    outcome: string | null;
  }
  const start = createVm(p);
  const seen = new Map<string, Node>([[keyOf(start), { parent: null, by: -1, next: [], outcome: null }]]);
  let queue: VmState[] = [start];
  let violation: Exploration['violation'] = null;
  let deadlock: Exploration['deadlock'] = null;
  let complete = true;
  const trace = (key: string): number[] => {
    const out: number[] = [];
    for (let k: string | null = key; k !== null;) {
      const n: Node = seen.get(k)!;
      if (n.by >= 0) out.unshift(n.by);
      k = n.parent;
    }
    return out;
  };
  while (queue.length) {
    const nextQueue: VmState[] = [];
    for (const s of queue) {
      const key = keyOf(s);
      const node = seen.get(key)!;
      if (finished(s)) {
        node.outcome = p.outcome(s);
        continue;
      }
      if (stuck(s)) {
        node.outcome = 'deadlock';
        deadlock ??= {
          schedule: trace(key),
          blocked: s.threads.flatMap((t, i) =>
            t.status === 'blocked' ? [`${p.threads[i].name} waits for ${t.on}`] : [],
          ),
        };
        continue;
      }
      for (const i of runnable(s)) {
        const n = stepVm(p, s, i);
        const k = keyOf(n);
        if (!seen.has(k)) {
          if (seen.size >= maxStates) {
            complete = false;
            continue;
          }
          seen.set(k, { parent: key, by: i, next: [], outcome: null });
          if (n.violation) violation ??= { message: n.violation, schedule: trace(k) };
          n.violation = null; // keep exploring past it
          nextQueue.push(n);
        }
        node.next.push(k);
      }
    }
    queue = nextQueue;
  }

  // Walk backwards from the terminal states. Whatever is never reached cannot end.
  let livelock: Exploration['livelock'] = null;
  if (complete) {
    const before = new Map<string, string[]>();
    for (const [k, n] of seen) for (const c of n.next) before.set(c, [...(before.get(c) ?? []), k]);
    const canEnd = new Set([...seen].filter(([, n]) => n.outcome !== null).map(([k]) => k));
    for (const k of canEnd) for (const b of before.get(k) ?? []) canEnd.add(b); // a Set iterates over later additions
    for (const k of seen.keys())
      if (!canEnd.has(k)) {
        livelock = { schedule: trace(k) };
        break;
      }
  }

  // Count schedules per outcome by dynamic programming over the state graph, when it has no cycles.
  const memo = new Map<string, Map<string, bigint>>();
  const visiting = new Set<string>();
  let cyclic = !complete;
  const count = (k: string): Map<string, bigint> => {
    const hit = memo.get(k);
    if (hit) return hit;
    const m = new Map<string, bigint>();
    if (visiting.has(k)) {
      cyclic = true;
      return m;
    }
    visiting.add(k);
    const n = seen.get(k)!;
    if (n.outcome !== null) m.set(n.outcome, 1n);
    for (const c of n.next) {
      if (cyclic) break;
      for (const [o, w] of count(c)) m.set(o, (m.get(o) ?? 0n) + w);
    }
    visiting.delete(k);
    memo.set(k, m);
    return m;
  };
  if (!cyclic) count(keyOf(start));
  const root = memo.get(keyOf(start));
  const names = [...new Set([...seen.values()].map((n) => n.outcome).filter((o) => o !== null))].sort();
  return {
    states: seen.size,
    complete,
    violation,
    deadlock,
    livelock,
    outcomes: names.map((outcome) => ({ outcome, schedules: cyclic ? null : (root?.get(outcome) ?? 0n) })),
  };
}
