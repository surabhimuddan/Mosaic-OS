import type { Kernel } from '../core/Kernel';
import type { Pid, Thread, Tid } from '../core/types';
import { findWaitCycle } from '../deadlock/WaitForGraph';
import {
  createMutex,
  mutexAcquire,
  mutexRelease,
  type MutexState,
} from './Mutex';
import {
  createSemaphore,
  semSignal,
  semWait,
  type SemaphoreState,
} from './Semaphore';

// locks are created on first use
export class SynchronizationManager {
  constructor(private readonly k: Kernel) {}

  private mutex(name: string): MutexState {
    const { mutexes } = this.k.s;
    let m = mutexes.get(name);
    if (!m) mutexes.set(name, (m = createMutex(name)));
    return m;
  }

  semaphore(name: string, initial = 1): SemaphoreState {
    const { semaphores } = this.k.s;
    let x = semaphores.get(name);
    if (!x) semaphores.set(name, (x = createSemaphore(name, initial)));
    return x;
  }

  // true if the thread keeps running
  acquire(t: Thread, name: string): boolean {
    const m = this.mutex(name);
    const owner = m.owner;
    const who = this.k.procs.tlabel(t);
    const base = { pid: t.pid, tid: t.tid, resource: name };
    this.k.emit('LOCK_REQUESTED', `${who} requested ${name}`, {
      ...base,
      data: { owner },
    });
    if (mutexAcquire(m, t.tid) === 'acquired') {
      this.k.emit('LOCK_ACQUIRED', `${who} acquired ${name}`, base);
      return true;
    }
    this.k.s.counters.lockContentions++;
    const ownerThread = this.k.s.threads.get(owner!);
    this.k.procs.block(
      t,
      { reason: 'mutex', target: name },
      `${name} is held by ${ownerThread ? this.k.procs.tlabel(ownerThread) : owner}`,
    );
    if (this.k.s.config.detectDeadlock) {
      const cycle = this.findDeadlock(t.tid);
      if (cycle) this.reportDeadlock(cycle);
    }
    return false;
  }

  // false if the thread was killed for releasing a lock it doesn't hold
  release(t: Thread, name: string): boolean {
    const m = this.mutex(name);
    if (m.owner !== t.tid) {
      this.k.emit(
        'SYSTEM_ERROR',
        `${this.k.procs.tlabel(t)} tried to release ${name}, which it does not own`,
        { pid: t.pid, tid: t.tid },
      );
      this.k.procs.terminate(t.pid, `released mutex ${name} without owning it`);
      return false;
    }
    this.handOff(m, t);
    return true;
  }

  private handOff(m: MutexState, t: Thread): void {
    const next = mutexRelease(m, t.tid);
    this.k.emit(
      'LOCK_RELEASED',
      `${this.k.procs.tlabel(t)} released ${m.name}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: m.name,
      },
    );
    if (next !== null) {
      const n = this.k.thread(next);
      this.k.emit(
        'LOCK_ACQUIRED',
        `${this.k.procs.tlabel(n)} acquired ${m.name} (handed over)`,
        {
          pid: n.pid,
          tid: next,
          resource: m.name,
        },
      );
      this.k.procs.wake(next, `acquired ${m.name}`);
    }
  }

  wait(t: Thread, name: string): boolean {
    const x = this.semaphore(name);
    const before = x.value;
    const ok = semWait(x, t.tid) === 'acquired';
    this.k.emit(
      'SEMAPHORE_WAIT',
      `${this.k.procs.tlabel(t)} wait(${name}): ${ok ? `${before} → ${x.value}` : 'value is 0, blocks'}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: name,
        data: { before, after: x.value },
      },
    );
    if (!ok)
      this.k.procs.block(
        t,
        { reason: 'semaphore', target: name },
        `semaphore ${name} is 0`,
      );
    return ok;
  }

  signal(t: Thread, name: string): void {
    const x = this.semaphore(name);
    const before = x.value;
    const woken = semSignal(x);
    this.k.emit(
      'SEMAPHORE_SIGNAL',
      `${this.k.procs.tlabel(t)} signal(${name}): ${woken === null ? `${before} → ${x.value}` : 'permit handed to a waiter'}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: name,
        data: { before, after: x.value, woken },
      },
    );
    if (woken !== null)
      this.k.procs.wake(woken, `semaphore ${name} was signalled`);
  }

  releaseAll(t: Thread): void {
    for (const m of this.k.s.mutexes.values()) {
      m.waiters = m.waiters.filter((w) => w !== t.tid);
      if (m.owner === t.tid) {
        this.k.emit(
          'RESOURCE_RELEASED',
          `${m.name} released because ${this.k.procs.tlabel(t)} exited`,
          {
            pid: t.pid,
            tid: t.tid,
            resource: m.name,
          },
        );
        this.handOff(m, t);
      }
    }
    for (const x of this.k.s.semaphores.values())
      x.waiters = x.waiters.filter((w) => w !== t.tid);
  }

  // one instance each, so a cycle here is a deadlock
  waitEdges(): { from: Tid; to: Tid; resource: string }[] {
    const edges: { from: Tid; to: Tid; resource: string }[] = [];
    for (const m of this.k.s.mutexes.values())
      if (m.owner !== null)
        for (const w of m.waiters)
          edges.push({ from: w, to: m.owner, resource: m.name });
    return edges;
  }

  findDeadlock(start?: Tid): Tid[] | null {
    return findWaitCycle(this.waitEdges(), start);
  }

  private reportDeadlock(cycle: Tid[]): void {
    const { s } = this.k;
    s.counters.deadlocks++;
    const edges = this.waitEdges().filter(
      (e) => cycle.includes(e.from) && cycle.includes(e.to),
    );
    const names = cycle.map((c) => this.k.procs.tlabel(this.k.thread(c)));
    this.k.emit(
      'DEADLOCK_DETECTED',
      `Deadlock: ${[...names, names[0]].join(' → ')}`,
      {
        data: {
          cycle: names,
          edges: edges.map((e) => ({
            from: this.k.procs.tlabel(this.k.thread(e.from)),
            to: this.k.procs.tlabel(this.k.thread(e.to)),
            resource: e.resource,
          })),
        },
      },
    );
  }

  // kills the process in the cycle with the least cpu time
  recover(): Pid {
    const cycle = this.findDeadlock();
    if (!cycle) throw new Error('there is no deadlock to recover from');
    const victim = cycle
      .map((c) => this.k.thread(c))
      .reduce((a, b) =>
        b.cpuTime < a.cpuTime || (b.cpuTime === a.cpuTime && b.pid > a.pid)
          ? b
          : a,
      );
    this.k.emit(
      'DEADLOCK_RESOLVED',
      `Recovery: terminating ${this.k.procs.label(victim.pid)}, which has the least CPU time to lose (${victim.cpuTime} ms)`,
      {
        pid: victim.pid,
        data: { cpuTime: victim.cpuTime },
      },
    );
    this.k.procs.terminate(victim.pid, 'killed to break a deadlock');
    return victim.pid;
  }
}
