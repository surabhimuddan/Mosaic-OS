import type { SystemConfig } from '../core/SystemConfig';
import type {
  Cpu,
  DiskState,
  Frame,
  KernelState,
  PageTableEntry,
  Pid,
  ProcessState,
  Tid,
  TlbEntry,
  WaitInfo,
  Channel,
  Counters,
  Instr,
  OpenFile,
} from '../core/types';
import type { Kernel } from '../core/Kernel';
import {
  processMetrics,
  systemMetrics,
  type ProcessMetrics,
  type SystemMetrics,
} from '../metrics/MetricsCollector';
import { POLICIES } from '../scheduling';
import type { GanttSegment } from '../metrics/Timeline';
import type { MutexState } from '../synchronization/Mutex';
import type { SemaphoreState } from '../synchronization/Semaphore';

export interface ThreadView {
  tid: Tid;
  pid: Pid;
  name: string;
  state: ProcessState;
  pc: number;
  length: number;
  upcoming: Instr[];
  regs: Record<string, number | string>;
  wait: WaitInfo | null;
  burstRemaining: number;
  level: number;
  cpuTime: number;
}

export interface ProcessView extends ProcessMetrics {
  ppid: Pid;
  kind: 'user' | 'app' | 'system';
  queueClass: number;
  threads: ThreadView[];
  children: Pid[];
  pages: number;
  resident: number;
  memoryRefs: number;
  openFiles: OpenFile[];
  exitCode: number | null;
  terminationReason: string | null;
  reaped: boolean;
  owns: string[];
  createdAt: number;
}

// everything the ui draws, plain data so it can be posted from the worker
export interface KernelView {
  now: number;
  step: number;
  logSeq: number;
  config: SystemConfig;
  processes: ProcessView[];
  // in the order the current policy would pick them
  ready: { tid: Tid; pid: Pid; name: string; detail: string }[];
  cpus: Cpu[];
  frames: Frame[];
  tables: { pid: Pid; entries: PageTableEntry[] }[];
  tlb: TlbEntry[];
  clockHand: number;
  frameWaiters: number;
  disk: DiskState;
  printer: { queue: Tid[]; current: Tid | null };
  mutexes: MutexState[];
  semaphores: SemaphoreState[];
  shared: [string, number][];
  channels: Channel[];
  deadlock: string[] | null;
  fs: { usedBlocks: number; totalBlocks: number; version: number };
  counters: Counters;
  system: SystemMetrics;
  nextEvents: { time: number; type: string; pid?: Pid }[];
  busy: boolean;
}

export function buildView(k: Kernel): KernelView {
  const s: KernelState = k.s;
  const metrics = processMetrics(s);
  const policy = POLICIES[s.config.scheduler];
  const ctx = { now: s.now, config: s.config };
  const ready = s.ready
    .map((tid) => k.sched.candidate(k.thread(tid)))
    .map((c) => ({ c, key: policy.key(c, ctx) }))
    .sort((a, b) => {
      for (let i = 0; i < a.key.length; i++)
        if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
      return 0;
    });
  const cycle = k.sync.findDeadlock();
  const resident = new Map<Pid, number>();
  for (const f of s.memory.frames)
    if (f.pid !== null && !f.busy)
      resident.set(f.pid, (resident.get(f.pid) ?? 0) + 1);
  return {
    now: s.now,
    step: s.step,
    logSeq: s.logSeq,
    config: s.config,
    processes: metrics.map((m) => {
      const p = k.proc(m.pid);
      return {
        ...m,
        ppid: p.ppid,
        kind: p.kind,
        queueClass: p.queueClass,
        children: p.children,
        pages: p.pages,
        resident: resident.get(p.pid) ?? 0,
        memoryRefs: p.memoryRefs,
        openFiles: p.openFiles,
        exitCode: p.exitCode,
        terminationReason: p.terminationReason,
        reaped: p.reaped,
        createdAt: p.createdAt,
        owns: [...s.mutexes.values()]
          .filter((x) => x.owner !== null && p.threads.includes(x.owner))
          .map((x) => x.name),
        threads: p.threads.map((tid) => {
          const t = k.thread(tid);
          return {
            tid,
            pid: p.pid,
            name: t.name,
            state: t.state,
            pc: t.pc,
            length: t.program.length,
            upcoming: t.program.slice(t.pc, t.pc + 6),
            regs: t.regs,
            wait: t.wait,
            burstRemaining:
              t.state === 'TERMINATED' ? 0 : k.procs.burstRemaining(t),
            level: t.level,
            cpuTime: t.cpuTime,
          };
        }),
      };
    }),
    ready: ready.map(({ c }) => ({
      tid: c.tid,
      pid: c.pid,
      name: c.name,
      detail: policy.describe(c, ctx),
    })),
    cpus: s.cpus,
    frames: s.memory.frames,
    tables: [...s.memory.tables].map(([pid, entries]) => ({ pid, entries })),
    tlb: s.memory.tlb,
    clockHand: s.memory.clockHand,
    frameWaiters: s.memory.frameWaiters.length,
    disk: s.disk,
    printer: {
      queue: s.printer.queue.map((q) => q.tid),
      current: s.printer.current,
    },
    mutexes: [...s.mutexes.values()],
    semaphores: [...s.semaphores.values()],
    shared: [...s.shared],
    channels: [...s.channels.values()],
    deadlock: cycle ? cycle.map((t) => k.procs.tlabel(k.thread(t))) : null,
    fs: {
      usedBlocks: s.fs.bitmap.filter(Boolean).length,
      totalBlocks: s.fs.bitmap.length,
      version: s.fs.version,
    },
    counters: s.counters,
    system: systemMetrics(s, metrics),
    nextEvents: k.queue
      .list(8)
      .map((e) => ({ time: e.time, type: e.type, pid: e.pid })),
    busy: k.queue.hasForegroundWork(),
  };
}

export function diffViews(a: KernelView, b: KernelView): string[] {
  const out: string[] = [];
  if (a.now !== b.now) out.push(`Clock advanced from ${a.now} to ${b.now} ms`);
  const before = new Map(a.processes.map((p) => [p.pid, p]));
  for (const p of b.processes) {
    const o = before.get(p.pid);
    const label = `${p.name} (P${p.pid})`;
    if (!o) {
      out.push(`${label} was created`);
      continue;
    }
    before.delete(p.pid);
    if (o.state !== p.state)
      out.push(`${label}: ${o.state} changed to ${p.state}`);
    if (o.priority !== p.priority)
      out.push(`${label}: priority ${o.priority} changed to ${p.priority}`);
    for (const r of p.owns)
      if (!o.owns.includes(r)) out.push(`${label} acquired ${r}`);
    for (const r of o.owns)
      if (!p.owns.includes(r)) out.push(`${label} released ${r}`);
    p.threads.forEach((t, i) => {
      const u = o.threads[i];
      if (u && u.pc !== t.pc)
        out.push(
          `${label}${p.threads.length > 1 ? ` ${t.name}` : ''}: program counter ${u.pc} → ${t.pc}`,
        );
    });
  }
  for (const p of before.values())
    out.push(`${p.name} (P${p.pid}) left the process table`);
  b.frames.forEach((f, i) => {
    const o = a.frames[i];
    if (!o) return void out.push(`Frame ${f.id} was added`);
    const was =
      o.pid === null
        ? 'empty'
        : `P${o.pid} page ${o.page}${o.busy ? ' (loading)' : ''}`;
    const is =
      f.pid === null
        ? 'empty'
        : `P${f.pid} page ${f.page}${f.busy ? ' (loading)' : ''}`;
    if (was !== is) out.push(`Frame ${f.id}: ${was} → ${is}`);
    else if (!o.dirty && f.dirty) out.push(`Frame ${f.id} became dirty`);
  });
  if (a.disk.head !== b.disk.head)
    out.push(`Disk head moved ${a.disk.head} → ${b.disk.head}`);
  if (a.disk.queue.length !== b.disk.queue.length)
    out.push(
      `Disk queue length ${a.disk.queue.length} → ${b.disk.queue.length}`,
    );
  for (const [name, v] of b.shared) {
    const o = a.shared.find(([n]) => n === name)?.[1];
    if (o !== v) out.push(`Shared variable ${name}: ${o ?? 'unset'} → ${v}`);
  }
  if (!a.deadlock && b.deadlock)
    out.push(`Deadlock formed: ${b.deadlock.join(' → ')}`);
  if (a.deadlock && !b.deadlock) out.push('Deadlock cleared');
  return out;
}

// bars still running, the timeline only gets them when they end
export function openSegments(view: KernelView): GanttSegment[] {
  return view.cpus
    .filter((c) => view.now > c.segmentStart)
    .map((c) => {
      const p = view.processes.find((x) =>
        x.threads.some((t) => t.tid === c.tid),
      );
      const run = c.phase === 'run';
      return {
        cpu: c.id,
        kind: c.phase,
        pid: run ? (p?.pid ?? null) : null,
        tid: run ? c.tid : null,
        name: run ? (p?.name ?? '') : c.phase,
        start: c.segmentStart,
        end: view.now,
        step: view.step,
        decision: c.decision,
        stop: 'still in progress',
        remaining: null,
      };
    });
}
