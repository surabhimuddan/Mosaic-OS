import { plural } from '../core/text';
import type { Kernel } from '../core/Kernel';
import type { Cpu, Thread, Tid } from '../core/types';
import { POLICIES } from './index';
import {
  selectNext,
  type Candidate,
  type PolicyContext,
  type SchedulerPolicy,
} from './Scheduler';

export class CpuManager {
  constructor(private readonly k: Kernel) {}

  get policy(): SchedulerPolicy {
    return POLICIES[this.k.s.config.scheduler];
  }

  private get ctx(): PolicyContext {
    return { now: this.k.s.now, config: this.k.s.config };
  }

  cpuOf(tid: Tid): Cpu | undefined {
    return this.k.s.cpus.find((c) => c.tid === tid);
  }

  candidate(t: Thread): Candidate {
    const p = this.k.proc(t.pid);
    return {
      tid: t.tid,
      pid: t.pid,
      name: this.k.procs.tlabel(t),
      arrival: p.arrival,
      readyOrder: t.readyOrder,
      remaining: this.k.procs.burstRemaining(t),
      priority: p.priority,
      waited: t.state === 'READY' ? this.k.s.now - t.stateSince : t.lastWait,
      level: t.level,
      queueClass: p.queueClass,
    };
  }

  makeReady(t: Thread, why: string): void {
    const { s } = this.k;
    this.k.procs.setState(t, 'READY');
    t.readyOrder = s.nextReadyOrder++;
    s.ready.push(t.tid);
    this.k.emit(
      'PROCESS_READY',
      `${this.k.procs.tlabel(t)} joined the ready queue: ${why}`,
      {
        pid: t.pid,
        tid: t.tid,
        data: { why, queueLength: s.ready.length },
      },
    );
    this.requestSchedule();
  }

  removeFromReady(tid: Tid): void {
    const i = this.k.s.ready.indexOf(tid);
    if (i >= 0) this.k.s.ready.splice(i, 1);
  }

  // many requests at one instant, one decision after everything else
  requestSchedule(): void {
    const { s } = this.k;
    if (s.schedulePending) return;
    s.schedulePending = true;
    this.k.queue.push('SCHEDULER_INVOKED', s.now);
  }

  schedule(): void {
    const { s } = this.k;
    s.schedulePending = false;
    s.counters.schedulerRuns++;
    const policy = this.policy;
    for (const cpu of s.cpus) {
      if (cpu.phase !== 'idle' || s.ready.length === 0) continue;
      const cands = s.ready.map((t) => this.candidate(this.k.thread(t)));
      this.dispatch(cpu, selectNext(policy, cands, this.ctx), cands, null);
    }
    if (policy.preemptive && policy.beats) {
      for (let i = 0; i < s.cpus.length && s.ready.length; i++) {
        const cands = s.ready.map((t) => this.candidate(this.k.thread(t)));
        const best = selectNext(policy, cands, this.ctx);
        // preempt the weakest running thread
        const running = s.cpus
          .filter((c) => c.phase === 'run')
          .map((c) => ({
            cpu: c,
            cand: this.candidate(this.k.thread(c.tid!)),
          }));
        if (!running.length) break;
        const weakest = running.reduce((w, r) =>
          policy.beats!(w.cand, r.cand, this.ctx) ? r : w,
        );
        if (!policy.beats(best, weakest.cand, this.ctx)) break;
        this.preempt(weakest.cpu, best, weakest.cand);
        this.dispatch(weakest.cpu, best, cands, weakest.cand);
      }
    }
    this.armHousekeeping();
    for (const cpu of s.cpus)
      if (
        cpu.phase === 'idle' &&
        cpu.since === s.now &&
        cpu.segmentStart === s.now
      )
        this.k.emit('CPU_IDLE', `CPU ${cpu.id} is idle: ${this.idleReason()}`, {
          resource: cpu.id,
          data: { reason: this.idleReason() },
        });
  }

  idleReason(): string {
    const waiting = [...this.k.s.threads.values()].filter(
      (t) => t.state === 'WAITING',
    );
    if (!waiting.length) return 'no process is ready and none is blocked';
    const by = new Map<string, number>();
    for (const t of waiting)
      by.set(t.wait!.reason, (by.get(t.wait!.reason) ?? 0) + 1);
    return `the ready queue is empty; blocked threads wait for ${[...by].map(([r, n]) => `${r} (${n})`).join(', ')}`;
  }

  // aging and boosts need ticks while threads wait, but must not keep the
  // machine alive
  private armHousekeeping(): void {
    const { s } = this.k;
    if (
      s.config.scheduler === 'priority-aging' &&
      s.ready.length &&
      !s.agingPending
    ) {
      s.agingPending = true;
      this.k.queue.push('AGING_TICK', s.now + s.config.agingInterval, {
        background: true,
      });
    }
    if (
      s.config.scheduler === 'mlfq' &&
      s.config.boostInterval > 0 &&
      !s.boostPending
    ) {
      s.boostPending = true;
      this.k.queue.push('PRIORITY_BOOST', s.now + s.config.boostInterval, {
        background: true,
      });
    }
  }

  onAgingTick(): void {
    this.k.s.agingPending = false;
    if (this.k.s.config.scheduler === 'priority-aging' && this.k.s.ready.length)
      this.requestSchedule();
  }

  onBoost(): void {
    const { s } = this.k;
    s.boostPending = false;
    if (s.config.scheduler !== 'mlfq') return;
    let moved = 0;
    for (const t of s.threads.values()) {
      if (t.state === 'TERMINATED' || t.level === 0) continue;
      const cpu = this.cpuOf(t.tid);
      if (cpu) this.settle(cpu);
      t.level = 0;
      t.sliceUsed = 0;
      if (cpu?.phase === 'run') this.armQuantum(cpu, t);
      moved++;
    }
    if (moved)
      this.k.emit(
        'QUEUE_LEVEL_CHANGED',
        `Priority boost: ${plural(moved, 'thread')} returned to level 0`,
        {
          data: { moved, boost: true },
        },
      );
    this.requestSchedule();
  }

  private preempt(cpu: Cpu, by: Candidate, running: Candidate): void {
    const t = this.k.thread(cpu.tid!);
    t.preemptions++;
    this.k.s.counters.preemptions++;
    const { policy, ctx } = this;
    this.k.emit(
      'PROCESS_PREEMPTED',
      `${running.name} preempted by ${by.name}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: cpu.id,
        data: {
          by: by.name,
          cause: 'policy',
          policy: policy.name,
          criterion: policy.criterion,
          running: policy.describe(running, ctx),
          ready: policy.describe(by, ctx),
        },
      },
    );
    this.leaveCpu(cpu, `preempted by ${by.name}`);
    this.makeReady(t, 'preempted');
  }

  private dispatch(
    cpu: Cpu,
    chosen: Candidate,
    eligible: Candidate[],
    displaced: Candidate | null,
  ): void {
    const { s } = this.k;
    const t = this.k.thread(chosen.tid);
    const { policy, ctx } = this;
    this.removeFromReady(chosen.tid);
    this.settle(cpu);
    this.closeSegment(cpu, 'a process became ready');
    const switching = cpu.lastTid !== null && cpu.lastTid !== chosen.tid;
    cpu.decision = this.k.emit(
      'PROCESS_DISPATCHED',
      `${policy.short} selected ${chosen.name} on CPU ${cpu.id}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: cpu.id,
        data: {
          policy: policy.name,
          policyId: policy.id,
          criterion: policy.criterion,
          chosen: { ...chosen, detail: policy.describe(chosen, ctx) },
          eligible: eligible.map((c) => ({
            ...c,
            detail: policy.describe(c, ctx),
          })),
          displaced: displaced
            ? { ...displaced, detail: policy.describe(displaced, ctx) }
            : null,
          contextSwitch: switching,
          quantum: policy.quantum?.(t.level, ctx) ?? null,
        },
      },
    );
    cpu.tid = chosen.tid;
    if (switching) {
      s.counters.contextSwitches++;
      t.contextSwitches++;
      this.k.mem.onContextSwitch(cpu.lastTid, t);
    }
    if (switching && s.config.contextSwitchCost > 0) {
      const from = s.threads.get(cpu.lastTid!);
      cpu.phase = 'switch';
      cpu.mode = 'kernel';
      this.k.emit(
        'CONTEXT_SWITCH_STARTED',
        `Saving ${from ? this.k.procs.tlabel(from) : 'previous context'}, loading ${chosen.name}`,
        {
          pid: t.pid,
          tid: t.tid,
          resource: cpu.id,
          data: {
            cost: s.config.contextSwitchCost,
            from: from?.pid ?? null,
            to: t.pid,
          },
        },
      );
      cpu.switchEvent = this.k.queue.push(
        'CONTEXT_SWITCH_COMPLETED',
        s.now + s.config.contextSwitchCost,
        {
          tid: t.tid,
          resource: cpu.id,
        },
      );
    } else this.begin(cpu, t);
  }

  onSwitchComplete(cpuId: number): void {
    const cpu = this.k.s.cpus[cpuId];
    cpu.switchEvent = null;
    this.settle(cpu);
    const t = this.k.thread(cpu.tid!);
    this.closeSegment(cpu, 'context switch finished');
    this.k.emit(
      'CONTEXT_SWITCH_COMPLETED',
      `${this.k.procs.tlabel(t)} restored on CPU ${cpu.id}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: cpu.id,
      },
    );
    this.begin(cpu, t);
    // something better may have arrived during the switch
    if (this.policy.preemptive && this.k.s.ready.length) this.requestSchedule();
  }

  private begin(cpu: Cpu, t: Thread): void {
    const { s } = this.k;
    this.k.procs.setState(t, 'RUNNING');
    t.firstRun ??= s.now;
    cpu.phase = 'run';
    cpu.mode = 'user';
    cpu.lastTid = t.tid;
    cpu.since = s.now;
    cpu.segmentStart = s.now;
    this.armQuantum(cpu, t);
    this.k.interp.execute(cpu);
  }

  private armQuantum(cpu: Cpu, t: Thread): void {
    this.k.queue.cancel(cpu.quantumEvent);
    cpu.quantumEvent = null;
    const q = this.policy.quantum?.(t.level, this.ctx) ?? null;
    if (q === null) return;
    // only MLFQ remembers a partly used slice
    if (this.policy.id !== 'mlfq') t.sliceUsed = 0;
    cpu.quantumEvent = this.k.queue.push(
      'TIME_QUANTUM_EXPIRED',
      this.k.s.now + Math.max(1, q - t.sliceUsed),
      { tid: t.tid, resource: cpu.id },
    );
  }

  onQuantum(cpuId: number): void {
    const { s } = this.k;
    const cpu = s.cpus[cpuId];
    cpu.quantumEvent = null;
    if (cpu.phase !== 'run') return;
    this.settle(cpu);
    const t = this.k.thread(cpu.tid!);
    const { policy, ctx } = this;
    const q = policy.quantum?.(t.level, ctx) ?? 0;
    const name = this.k.procs.tlabel(t);
    t.sliceUsed = 0;
    if (policy.id === 'mlfq') this.demote(t, q);
    const me = this.candidate(t);
    const rival = s.ready
      .map((x) => this.candidate(this.k.thread(x)))
      .find((c) => {
        if (policy.id === 'mlfq') return c.level <= me.level;
        if (policy.id === 'mlq') return c.queueClass <= me.queueClass;
        return true;
      });
    this.k.emit(
      'TIME_QUANTUM_EXPIRED',
      rival
        ? `Quantum of ${q} ms expired for ${name}`
        : `Quantum expired for ${name}, but nobody else is eligible, so it continues`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: cpu.id,
        data: {
          quantum: q,
          remaining: me.remaining,
          preempted: Boolean(rival),
          queueLength: s.ready.length,
        },
      },
    );
    if (!rival) {
      this.armQuantum(cpu, t);
      return;
    }
    t.preemptions++;
    s.counters.preemptions++;
    this.k.emit('PROCESS_PREEMPTED', `${name} preempted: quantum expired`, {
      pid: t.pid,
      tid: t.tid,
      resource: cpu.id,
      data: {
        cause: 'quantum',
        quantum: q,
        policy: policy.name,
        remaining: me.remaining,
        queueLength: s.ready.length,
      },
    });
    this.leaveCpu(cpu, `quantum of ${q} ms expired`);
    this.makeReady(t, 'quantum expired');
  }

  private demote(t: Thread, quantum: number): void {
    if (t.level >= this.k.s.config.levelQuanta.length - 1) return;
    t.level++;
    this.k.emit(
      'QUEUE_LEVEL_CHANGED',
      `${this.k.procs.tlabel(t)} used its whole allotment and drops to level ${t.level}`,
      { pid: t.pid, tid: t.tid, data: { level: t.level, quantum } },
    );
  }

  // safe to call twice at the same time
  settle(cpu: Cpu): void {
    const { now } = this.k.s;
    const dt = now - cpu.since;
    cpu.since = now;
    if (dt === 0) return;
    if (cpu.phase === 'idle') cpu.idle += dt;
    else if (cpu.phase === 'switch') cpu.switching += dt;
    else {
      cpu.busy += dt;
      const t = this.k.thread(cpu.tid!);
      t.cpuTime += dt;
      t.sliceUsed += dt;
      if (t.remaining !== null) t.remaining -= dt;
      t.stateSince = now;
    }
  }

  // also cancels the events that expected the thread to keep running
  leaveCpu(cpu: Cpu, why: string, finished = false): void {
    this.settle(cpu);
    const t = this.k.thread(cpu.tid!);
    if (this.policy.id === 'mlfq' && !finished) {
      // blocking exactly at the end of the slice still uses it up, and its
      // timer will never fire
      const q = this.policy.quantum?.(t.level, this.ctx) ?? null;
      if (q !== null && t.sliceUsed >= q) {
        t.sliceUsed = 0;
        this.demote(t, q);
      }
    }
    this.k.queue.cancel(cpu.burstEvent);
    this.k.queue.cancel(cpu.quantumEvent);
    this.k.queue.cancel(cpu.switchEvent);
    cpu.burstEvent = cpu.quantumEvent = cpu.switchEvent = null;
    this.closeSegment(cpu, why, this.k.procs.burstRemaining(t));
    cpu.phase = 'idle';
    cpu.mode = 'kernel';
    cpu.tid = null;
    cpu.decision = null;
    this.requestSchedule();
  }

  private closeSegment(
    cpu: Cpu,
    stop: string,
    remaining: number | null = null,
  ): void {
    const { s } = this.k;
    if (s.now > cpu.segmentStart) {
      const t = cpu.tid !== null ? s.threads.get(cpu.tid) : undefined;
      if (this.k.rec.enabled)
        this.k.rec.gantt.push({
          cpu: cpu.id,
          kind: cpu.phase,
          pid: t?.pid ?? null,
          tid: t?.tid ?? null,
          name: t ? (this.k.s.processes.get(t.pid)?.name ?? '') : '',
          start: cpu.segmentStart,
          end: s.now,
          step: s.step,
          decision: cpu.decision,
          stop,
          remaining,
        });
    }
    cpu.segmentStart = s.now;
  }

  onConfigChange(): void {
    for (const t of this.k.s.threads.values())
      if (t.state !== 'TERMINATED')
        t.level = this.policy.id === 'mlq' ? this.k.proc(t.pid).queueClass : 0;
    for (const cpu of this.k.s.cpus)
      if (cpu.phase === 'run') {
        this.settle(cpu);
        const t = this.k.thread(cpu.tid!);
        t.sliceUsed = 0;
        this.armQuantum(cpu, t);
      }
    if (this.k.s.ready.length) this.requestSchedule();
  }
}
