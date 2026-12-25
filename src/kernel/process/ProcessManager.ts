import { plural } from '../core/text';
import type { Kernel } from '../core/Kernel';
import type { SpawnSpec } from '../core/Commands';
import type { Instr, Pid, Process, ProcessState, Thread, Tid, WaitInfo } from '../core/types';

/** Legal state transitions. Anything else is a kernel bug and throws. */
export const TRANSITIONS: Record<ProcessState, readonly ProcessState[]> = {
  NEW: ['READY', 'TERMINATED'],
  READY: ['RUNNING', 'SUSPENDED_READY', 'TERMINATED'],
  RUNNING: ['READY', 'WAITING', 'TERMINATED'],
  WAITING: ['READY', 'SUSPENDED_WAITING', 'TERMINATED'],
  SUSPENDED_READY: ['READY', 'TERMINATED'],
  SUSPENDED_WAITING: ['WAITING', 'SUSPENDED_READY', 'TERMINATED'],
  TERMINATED: [],
};

export const MAX_LIVE_PROCESSES = 256;
export const MAX_PROGRAM_LENGTH = 5000;

/** Instructions that take the thread off the CPU, and so end a CPU burst. */
export function isBlocking(i: Instr): boolean {
  switch (i.op) {
    case 'IO':
    case 'DISK':
    case 'SLEEP':
    case 'WAIT_CHILD':
    case 'WAIT_INPUT':
    case 'EXIT':
    case 'EXEC':
      return true;
    default:
      return false;
  }
}

export class ProcessManager {
  constructor(private readonly k: Kernel) {}

  spawn(spec: SpawnSpec): Process {
    const { s } = this.k;
    const live = [...s.processes.values()].filter((p) => p.completedAt === null).length;
    if (live >= MAX_LIVE_PROCESSES)
      throw new Error(`process table full (${MAX_LIVE_PROCESSES} live processes)`);
    const pages = spec.pages ?? 0;
    const programs = [spec.program, ...(spec.threads ?? [])];
    if (programs.some((p) => p.length > MAX_PROGRAM_LENGTH)) throw new Error('program too long');
    const arrival = Math.max(s.now, spec.arrival ?? s.now);
    const parent = spec.parent !== undefined ? s.processes.get(spec.parent) : undefined;
    if (spec.parent && (!parent || parent.completedAt !== null))
      throw new Error(`no live parent process ${spec.parent}`);
    this.k.mem.reserve(pages); // throws when the backing store cannot hold it

    const pid = s.nextPid++;
    const proc: Process = {
      pid,
      ppid: parent?.pid ?? (s.config.init && pid !== 1 ? 1 : 0),
      name: spec.name,
      kind: spec.kind ?? 'user',
      priority: spec.priority ?? 5,
      queueClass: Math.max(0, Math.min(s.config.levelQuanta.length - 1, spec.queueClass ?? 0)),
      threads: [],
      children: [],
      createdAt: s.now,
      arrival,
      completedAt: null,
      admitted: false,
      exitCode: null,
      terminationReason: null,
      reaped: false,
      pages: 0,
      peakPages: 0,
      openFiles: [],
      nextFd: 3,
      burstTotal: 0,
      memoryRefs: 0,
      pageFaults: 0,
    };
    s.processes.set(pid, proc);
    s.counters.created++;
    s.processes.get(proc.ppid)?.children.push(pid);
    programs.forEach((program, i) => this.addThread(proc, program, i === 0 ? 'main' : `thread ${i + 1}`));
    proc.burstTotal = programs.reduce((a, p) => a + p.reduce((x, ins) => x + this.k.interp.cost(ins), 0), 0);
    this.k.emit(
      'PROCESS_CREATED',
      `${this.label(pid)} created by ${proc.ppid ? this.label(proc.ppid) : 'the boot loader'}`,
      {
        pid,
        data: {
          ppid: proc.ppid,
          priority: proc.priority,
          pages,
          threads: proc.threads.length,
          arrival,
          burst: proc.burstTotal,
        },
      },
    );
    this.k.mem.createSpace(pid, pages);
    this.k.queue.push('PROCESS_ARRIVAL', arrival, { pid });
    return proc;
  }

  private addThread(proc: Process, program: readonly Instr[], name: string): Thread {
    const { s } = this.k;
    const t: Thread = {
      tid: s.nextTid++,
      pid: proc.pid,
      name,
      state: 'NEW',
      program: program.map((i) => ({ ...i })),
      pc: 0,
      regs: {},
      remaining: null,
      burstTail: 0,
      wait: null,
      pendingIo: 0,
      pendingInput: 0,
      faulting: false,
      readyOrder: 0,
      stateSince: s.now,
      lastWait: 0,
      level: s.config.scheduler === 'mlq' ? proc.queueClass : 0,
      sliceUsed: 0,
      readyTime: 0,
      blockedTime: 0,
      suspendedTime: 0,
      cpuTime: 0,
      maxReadyStretch: 0,
      contextSwitches: 0,
      preemptions: 0,
      firstRun: null,
      finishedAt: null,
    };
    this.recomputeTail(t);
    s.threads.set(t.tid, t);
    proc.threads.push(t.tid);
    return t;
  }

  /** Arrival: the long-term scheduler admits the process and its threads become ready. */
  admit(pid: Pid): void {
    const p = this.k.s.processes.get(pid);
    if (!p || p.completedAt !== null) return;
    p.admitted = true;
    this.k.emit('PROCESS_ADMITTED', `${this.label(pid)} admitted to the system`, { pid });
    for (const tid of p.threads) this.k.sched.makeReady(this.k.thread(tid), 'arrived');
  }

  /** Accumulate the time spent in the current state, then switch. */
  setState(t: Thread, to: ProcessState): void {
    if (!TRANSITIONS[t.state].includes(to))
      throw new Error(`illegal transition ${t.state} -> ${to} for thread ${t.tid} at t=${this.k.s.now}`);
    const { now } = this.k.s;
    const dt = now - t.stateSince;
    switch (t.state) {
      case 'READY':
        t.readyTime += dt;
        t.lastWait = dt;
        t.maxReadyStretch = Math.max(t.maxReadyStretch, dt);
        break;
      case 'WAITING':
        t.blockedTime += dt;
        break;
      case 'SUSPENDED_READY':
      case 'SUSPENDED_WAITING':
        t.suspendedTime += dt;
        break;
      // RUNNING time is settled by the CPU; NEW time precedes arrival and is not charged.
    }
    t.state = to;
    t.stateSince = now;
  }

  /** Take the running thread off its CPU and park it. */
  block(t: Thread, wait: Omit<WaitInfo, 'since'>, why: string): void {
    const cpu = this.k.sched.cpuOf(t.tid);
    if (cpu) this.k.sched.leaveCpu(cpu, `blocked: ${why}`);
    this.setState(t, 'WAITING');
    t.wait = { ...wait, since: this.k.s.now };
    this.k.emit('PROCESS_BLOCKED', `${this.tlabel(t)} blocked: ${why}`, {
      pid: t.pid,
      tid: t.tid,
      resource: wait.target,
      data: { reason: wait.reason, target: wait.target, why },
    });
  }

  /** The awaited event happened. A suspended thread stays suspended but is no longer waiting. */
  wake(tid: Tid, why: string): void {
    const t = this.k.s.threads.get(tid);
    if (!t || t.state === 'TERMINATED') return;
    if (t.state === 'SUSPENDED_WAITING') {
      this.setState(t, 'SUSPENDED_READY');
      t.wait = null;
      return;
    }
    if (t.state !== 'WAITING') return;
    t.wait = null;
    this.k.sched.makeReady(t, why);
  }

  suspend(pid: Pid): void {
    const p = this.live(pid);
    if (p.kind === 'system')
      throw new Error(`${this.label(pid)} is a system process and cannot be suspended`);
    let changed = false;
    for (const tid of p.threads) {
      const t = this.k.thread(tid);
      const cpu = this.k.sched.cpuOf(tid);
      if (cpu) {
        // Off the CPU (or out of an unfinished context switch) and straight to suspended.
        const wasRunning = t.state === 'RUNNING';
        this.k.sched.leaveCpu(cpu, 'suspended');
        if (wasRunning) this.setState(t, 'READY');
      }
      if (t.state === 'READY') {
        this.k.sched.removeFromReady(tid);
        this.setState(t, 'SUSPENDED_READY');
        changed = true;
      } else if (t.state === 'WAITING') {
        this.setState(t, 'SUSPENDED_WAITING');
        changed = true;
      }
    }
    if (!changed) throw new Error(`${this.label(pid)} has no thread that can be suspended`);
    const frames = this.k.mem.swapOut(pid);
    this.k.emit(
      'PROCESS_SUSPENDED',
      `${this.label(pid)} suspended; ${plural(frames, 'resident page')} swapped out`,
      { pid, data: { frames } },
    );
  }

  resume(pid: Pid): void {
    const p = this.live(pid);
    let changed = false;
    this.k.emit('PROCESS_RESUMED', `${this.label(pid)} resumed`, { pid });
    for (const tid of p.threads) {
      const t = this.k.thread(tid);
      if (t.state === 'SUSPENDED_READY') {
        this.k.sched.makeReady(t, 'resumed');
        changed = true;
      } else if (t.state === 'SUSPENDED_WAITING') {
        this.setState(t, 'WAITING');
        changed = true;
      }
    }
    if (!changed) throw new Error(`${this.label(pid)} is not suspended`);
  }

  /** End one thread. The process ends with its last thread. */
  exitThread(t: Thread, reason: string): void {
    const cpu = this.k.sched.cpuOf(t.tid);
    if (cpu) this.k.sched.leaveCpu(cpu, reason, true);
    this.k.sched.removeFromReady(t.tid);
    this.setState(t, 'TERMINATED');
    t.finishedAt = this.k.s.now;
    t.wait = null;
    this.k.sync.releaseAll(t);
    this.k.ipc.forget(t.tid);
    this.k.io.forget(t.tid);
    this.k.mem.unpin(t.tid);
    const p = this.k.proc(t.pid);
    if (p.threads.length > 1)
      this.k.emit('THREAD_EXITED', `${this.tlabel(t)} exited`, { pid: t.pid, tid: t.tid });
    if (p.completedAt === null && p.threads.every((x) => this.k.thread(x).state === 'TERMINATED'))
      this.finish(p, 0, reason);
  }

  /** Terminate a process and everything it owns. */
  terminate(pid: Pid, reason: string, code = 1): void {
    const p = this.live(pid);
    p.exitCode = code;
    p.terminationReason = reason;
    if (!p.admitted) this.finish(p, code, reason); // killed before arrival: its arrival event finds nothing to do
    for (const tid of [...p.threads]) {
      const t = this.k.thread(tid);
      if (t.state !== 'TERMINATED') this.exitThread(t, reason);
    }
  }

  private finish(p: Process, code: number, reason: string): void {
    if (p.completedAt !== null) return;
    const { s } = this.k;
    p.completedAt = s.now;
    p.exitCode ??= code;
    p.terminationReason ??= reason;
    s.counters.completed++;
    for (const f of p.openFiles)
      this.k.emit('FILE_CLOSED', `${this.label(p.pid)} closed ${f.path} (process exit)`, { pid: p.pid });
    p.openFiles = [];
    const released = this.k.mem.destroySpace(p.pid);
    // Orphans are adopted by init when it exists.
    const adopter = s.config.init && p.pid !== 1 ? 1 : 0;
    for (const c of p.children) {
      const child = s.processes.get(c);
      if (!child) continue;
      child.ppid = adopter;
      if (adopter) {
        s.processes.get(1)?.children.push(c);
        if (child.completedAt !== null) child.reaped = true;
      }
    }
    p.children = [];
    this.k.emit('PROCESS_TERMINATED', `${this.label(p.pid)} terminated: ${p.terminationReason}`, {
      pid: p.pid,
      data: {
        reason: p.terminationReason,
        code: p.exitCode,
        turnaround: p.completedAt - p.arrival,
        framesReleased: released,
        cpuTime: p.threads.reduce((a, x) => a + this.k.thread(x).cpuTime, 0),
      },
    });
    const parent = s.processes.get(p.ppid);
    if (!parent || parent.completedAt !== null || (s.config.init && parent.pid === 1)) p.reaped = true;
    else {
      const waiter = parent.threads.map((x) => this.k.thread(x)).find((t) => t.wait?.reason === 'child');
      if (waiter) {
        this.reapChild(waiter, p);
        this.wake(waiter.tid, `child ${p.name} exited`);
      }
    }
  }

  reapChild(waiter: Thread, child: Process): void {
    child.reaped = true;
    waiter.regs.wait = child.pid;
    const parent = this.k.proc(waiter.pid);
    parent.children = parent.children.filter((c) => c !== child.pid);
  }

  /** Drop finished, reaped processes from the table. */
  reap(): number {
    const { s } = this.k;
    let n = 0;
    for (const p of [...s.processes.values()]) {
      if (p.completedAt === null) continue;
      if (!p.reaped && s.processes.get(p.ppid)?.completedAt === null) continue; // zombie with a live parent
      for (const t of p.threads) s.threads.delete(t);
      s.processes.delete(p.pid);
      const parent = s.processes.get(p.ppid);
      if (parent) parent.children = parent.children.filter((c) => c !== p.pid);
      n++;
    }
    return n;
  }

  /** Move to the next instruction, keeping the burst length prediction up to date. */
  advance(t: Thread): void {
    const done = t.program[t.pc];
    t.pc++;
    t.remaining = null;
    this.k.s.counters.instructions++;
    const next = t.program[t.pc];
    if (!next) t.burstTail = 0;
    else if (isBlocking(done) || isBlocking(next)) this.recomputeTail(t);
    else t.burstTail -= this.k.interp.cost(next);
  }

  recomputeTail(t: Thread): void {
    let sum = 0;
    const cur = t.program[t.pc];
    if (cur && !isBlocking(cur)) {
      for (let i = t.pc + 1; i < t.program.length; i++) {
        sum += this.k.interp.cost(t.program[i]);
        if (isBlocking(t.program[i])) break;
      }
    }
    t.burstTail = sum;
  }

  /** CPU time left in the current burst, including progress not yet settled. */
  burstRemaining(t: Thread): number {
    const cur = t.program[t.pc];
    if (!cur) return 0;
    let rem = t.remaining ?? this.k.interp.cost(cur);
    const cpu = this.k.sched.cpuOf(t.tid);
    if (cpu?.phase === 'run') rem -= this.k.s.now - cpu.since;
    return rem + t.burstTail;
  }

  live(pid: Pid): Process {
    const p = this.k.s.processes.get(pid);
    if (!p) throw new Error(`no process with PID ${pid}`);
    if (p.completedAt !== null) throw new Error(`process ${pid} has already terminated`);
    return p;
  }

  label(pid: Pid): string {
    const p = this.k.s.processes.get(pid);
    return p ? `${p.name} (P${pid})` : `P${pid}`;
  }

  tlabel(t: Thread): string {
    const p = this.k.s.processes.get(t.pid);
    return p && p.threads.length > 1 ? `${p.name} (P${t.pid}) ${t.name}` : this.label(t.pid);
  }
}

/** A process has one state for display: that of its most active thread. */
export function processState(p: Process, threads: Map<Tid, Thread>): ProcessState {
  if (p.completedAt !== null) return 'TERMINATED';
  const states = p.threads.map((t) => threads.get(t)!.state);
  for (const s of ['RUNNING', 'READY', 'WAITING', 'SUSPENDED_READY', 'SUSPENDED_WAITING', 'NEW'] as const)
    if (states.includes(s)) return s;
  return 'TERMINATED';
}
