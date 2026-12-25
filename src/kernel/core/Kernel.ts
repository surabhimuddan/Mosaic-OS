import { plural } from './text';
import { FileManager } from '../filesystem/FileManager';
import { createFs, importImage } from '../filesystem/VirtualFileSystem';
import { IOManager } from '../io/IOManager';
import { IpcManager } from '../ipc/IpcManager';
import { MemoryManager } from '../memory/MemoryManager';
import { Recorder } from '../metrics/Timeline';
import { ProcessManager } from '../process/ProcessManager';
import { CpuManager } from '../scheduling/CpuManager';
import { SynchronizationManager } from '../synchronization/SynchronizationManager';
import type { Command, CommandResult } from './Commands';
import { EventQueue, createEventQueue } from './EventQueue';
import { VERBOSE_LOG_TYPES, type LogEvent, type LogType, type SimEvent } from './EventTypes';
import { Interpreter } from './Interpreter';
import { createRng } from './RandomGenerator';
import { HOT_CONFIG, makeConfig, type SystemConfig } from './SystemConfig';
import type { KernelState, Pid, Process, Thread, Tid, Time } from './types';

/** Events allowed at one virtual instant before the kernel assumes a zero-time livelock and panics. */
const SAME_TIME_LIMIT = 100_000;

export function createState(config: SystemConfig): KernelState {
  return {
    now: 0,
    step: 0,
    config: { ...config },
    rng: createRng(config.seed),
    queue: createEventQueue(),
    processes: new Map(),
    threads: new Map(),
    nextPid: 1,
    nextTid: 1,
    nextReadyOrder: 1,
    logSeq: 0,
    ready: [],
    cpus: Array.from({ length: config.cores }, (_, id) => ({
      id,
      phase: 'idle' as const,
      mode: 'kernel' as const,
      tid: null,
      lastTid: null,
      since: 0,
      segmentStart: 0,
      decision: null,
      burstEvent: null,
      quantumEvent: null,
      switchEvent: null,
      busy: 0,
      idle: 0,
      switching: 0,
    })),
    schedulePending: false,
    agingPending: false,
    boostPending: false,
    memory: {
      frames: Array.from({ length: config.frames }, (_, i) =>
        MemoryManager.frame(i, i < config.kernelFrames),
      ),
      tables: new Map(),
      tlb: [],
      loads: [],
      frameWaiters: [],
      clockHand: config.kernelFrames,
      useCounter: 0,
      freeSlots: [],
      nextSlot: 0,
      lastEviction: null,
    },
    disk: {
      head: config.initialHead,
      direction: 1,
      queue: [],
      current: null,
      dispatchPending: false,
      nextId: 1,
      busy: 0,
      served: 0,
      headMovement: 0,
      totalWait: 0,
    },
    printer: { queue: [], current: null, event: null },
    mutexes: new Map(),
    semaphores: new Map(),
    shared: new Map(),
    channels: new Map(),
    fs: createFs(config.fsBlocks, config.fsBlockSize),
    counters: {
      contextSwitches: 0,
      preemptions: 0,
      schedulerRuns: 0,
      memoryRefs: 0,
      pageFaults: 0,
      dirtyEvictions: 0,
      evictions: 0,
      tlbHits: 0,
      tlbMisses: 0,
      accessNs: 0,
      syscalls: 0,
      interrupts: 0,
      ioRequests: 0,
      lockContentions: 0,
      deadlocks: 0,
      messages: 0,
      created: 0,
      completed: 0,
      instructions: 0,
    },
    sameTime: { time: 0, count: 0 },
  };
}

/**
 * The simulated kernel: a deterministic discrete-event machine.
 *
 * All mutable simulation state is the plain-data tree `s`. The managers hold no state of their own, so
 * a structuredClone of `s` is a complete checkpoint. Nothing here knows about time in the real world,
 * the browser or React.
 */
export class Kernel {
  s: KernelState;
  rec: Recorder;
  readonly queue: EventQueue;
  readonly procs = new ProcessManager(this);
  readonly sched = new CpuManager(this);
  readonly mem = new MemoryManager(this);
  readonly sync = new SynchronizationManager(this);
  readonly io = new IOManager(this);
  readonly ipc = new IpcManager(this);
  readonly files = new FileManager(this);
  readonly interp = new Interpreter(this);
  private readonly sampler = { cpuBusy: 0, switching: 0 };

  /** Build a fresh machine from a configuration, or wrap an existing state (for replay). */
  constructor(source: Partial<SystemConfig> | KernelState = {}, recorder = new Recorder()) {
    this.rec = recorder;
    if ('queue' in source && 'cpus' in source) {
      this.s = source;
      this.queue = new EventQueue(this.s.queue);
      return;
    }
    this.s = createState(makeConfig(source as Partial<SystemConfig>));
    this.queue = new EventQueue(this.s.queue);
    const c = this.s.config;
    this.emit(
      'BOOT',
      `MOSAIC kernel up: ${plural(c.cores, 'CPU')}, ${c.frames} frames of ${c.pageSize} bytes, scheduler ${c.scheduler}, seed ${c.seed}`,
    );
    if (c.sampleInterval > 0) this.queue.push('METRICS_SAMPLED', c.sampleInterval, { background: true });
    if (c.init)
      this.procs.spawn({
        name: 'init',
        kind: 'system',
        priority: 0,
        pages: 2,
        program: [{ op: 'COMPUTE', ms: 1 }, { op: 'WAIT_INPUT' }],
      });
  }

  thread(tid: Tid): Thread {
    const t = this.s.threads.get(tid);
    if (!t) throw new Error(`no thread ${tid}`);
    return t;
  }

  proc(pid: Pid): Process {
    const p = this.s.processes.get(pid);
    if (!p) throw new Error(`no process ${pid}`);
    return p;
  }

  /** Append to the observable log. The sequence advances even when recording is off, so replays agree. */
  emit(
    type: LogType,
    message: string,
    extra: Pick<LogEvent, 'pid' | 'tid' | 'resource' | 'data'> = {},
  ): number {
    const seq = ++this.s.logSeq;
    if (this.rec.enabled) {
      const { trace } = this.s.config;
      if (trace === 'full' || (trace === 'essential' && !VERBOSE_LOG_TYPES.has(type)))
        this.rec.log.push({ seq, step: this.s.step, time: this.s.now, type, message, ...extra });
    }
    return seq;
  }

  /** Apply an external command. Errors are returned, and a rejected command must not change the state. */
  dispatch(cmd: Command): CommandResult {
    try {
      return this.applyCommand(cmd);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  private applyCommand(cmd: Command): CommandResult {
    const { s } = this;
    switch (cmd.type) {
      case 'spawn':
        return { ok: true, pid: this.procs.spawn(cmd.spec).pid };
      case 'kill': {
        if (this.procs.live(cmd.pid).kind === 'system')
          throw new Error('system processes cannot be terminated');
        this.procs.terminate(cmd.pid, cmd.reason ?? 'killed by the user', 137);
        return { ok: true };
      }
      case 'suspend':
        this.procs.suspend(cmd.pid);
        return { ok: true };
      case 'resume':
        this.procs.resume(cmd.pid);
        return { ok: true };
      case 'nice': {
        if (!Number.isInteger(cmd.priority) || cmd.priority < 0 || cmd.priority > 99)
          throw new Error('priority must be an integer from 0 to 99');
        const p = this.procs.live(cmd.pid);
        const old = p.priority;
        p.priority = cmd.priority;
        this.emit('PRIORITY_CHANGED', `${this.procs.label(cmd.pid)} priority ${old} → ${cmd.priority}`, {
          pid: cmd.pid,
          data: { old, priority: cmd.priority },
        });
        if (s.ready.length) this.sched.requestSchedule();
        return { ok: true };
      }
      case 'configure': {
        const cold = Object.keys(cmd.patch).filter((key) => !(HOT_CONFIG as readonly string[]).includes(key));
        if (cold.length) throw new Error(`${cold.join(', ')} can only change at boot`);
        const old = s.config;
        s.config = makeConfig({ ...old, ...cmd.patch });
        const changes = Object.keys(cmd.patch).map(
          (key) =>
            `${key} ${String(old[key as keyof SystemConfig])} → ${String(s.config[key as keyof SystemConfig])}`,
        );
        this.emit('CONFIG_CHANGED', `Configuration: ${changes.join(', ')}`, { data: { patch: cmd.patch } });
        if (cmd.patch.syscallCost !== undefined)
          for (const t of s.threads.values()) this.procs.recomputeTail(t);
        if (
          ['scheduler', 'quantum', 'priorityOrder', 'agingInterval', 'boostInterval'].some(
            (key) => key in cmd.patch,
          )
        )
          this.sched.onConfigChange();
        return { ok: true };
      }
      case 'resizeFrames':
        this.mem.resize(cmd.frames);
        this.emit('CONFIG_CHANGED', `Physical memory is now ${cmd.frames} frames`, {
          data: { frames: cmd.frames },
        });
        return { ok: true };
      case 'input': {
        const p = this.procs.live(cmd.pid);
        const t = this.thread(p.threads[0]);
        if (cmd.work.length > 500) throw new Error('too much work in one input event');
        t.program = [...t.program, ...cmd.work.map((i) => ({ ...i })), { op: 'WAIT_INPUT' }];
        s.counters.interrupts++;
        this.emit(
          'INTERRUPT_RAISED',
          `Input device raised an interrupt for ${this.procs.label(cmd.pid)}: ${cmd.label ?? 'user input'}`,
          { pid: cmd.pid, tid: t.tid, resource: 'keyboard' },
        );
        this.emit(
          'INTERRUPT_HANDLED',
          `Input delivered to ${this.procs.label(cmd.pid)}: ${cmd.label ?? 'user input'}`,
          {
            pid: cmd.pid,
            tid: t.tid,
            resource: 'keyboard',
            data: { device: 'keyboard', what: cmd.label ?? 'user input' },
          },
        );
        if (t.wait?.reason === 'input')
          this.procs.wake(t.tid, `input arrived (${cmd.label ?? 'user input'})`);
        else t.pendingInput++;
        return { ok: true };
      }
      case 'semaphore':
        if (s.semaphores.has(cmd.name)) throw new Error(`semaphore ${cmd.name} already exists`);
        this.sync.semaphore(cmd.name, cmd.value);
        return { ok: true };
      case 'shared':
        s.shared.set(cmd.name, cmd.value);
        return { ok: true };
      case 'channel':
        if (!Number.isInteger(cmd.capacity) || cmd.capacity < 0 || cmd.capacity > 1024)
          throw new Error('capacity must be 0–1024');
        this.ipc.channel(cmd.name, cmd.capacity);
        return { ok: true };
      case 'recoverDeadlock':
        return { ok: true, pid: this.sync.recover() };
      case 'fs':
        return this.files.command(cmd.pid, cmd.op);
      case 'loadFs': {
        const errors = importImage(s.fs, cmd.image, s.config.fileAllocation);
        this.emit(
          'FILE_SYSTEM',
          `File system mounted: ${plural(cmd.image.files.length, 'file')}, ${cmd.image.dirs.length} director${cmd.image.dirs.length === 1 ? 'y' : 'ies'}`,
          { data: { errors } },
        );
        return { ok: true, value: errors.join('\n') };
      }
      case 'reap':
        return { ok: true, value: String(this.procs.reap()) };
    }
  }

  /** Process one queue event. Returns it, or null when nothing is pending. */
  step(): SimEvent | null {
    const ev = this.queue.pop();
    if (!ev) return null;
    const { s } = this;
    if (ev.time < s.now) throw new Error(`time ran backwards: ${ev.type} at ${ev.time}, now ${s.now}`);
    if (ev.time === s.sameTime.time) {
      if (++s.sameTime.count > SAME_TIME_LIMIT)
        throw new Error(`kernel panic: more than ${SAME_TIME_LIMIT} events at t=${s.now}`);
    } else s.sameTime = { time: ev.time, count: 1 };
    s.now = ev.time;
    s.step++;
    switch (ev.type) {
      case 'PROCESS_ARRIVAL':
        this.procs.admit(ev.pid!);
        break;
      case 'SCHEDULER_INVOKED':
        this.sched.schedule();
        break;
      case 'CPU_BURST_COMPLETE':
        this.interp.onBurstComplete(ev.resource as number);
        break;
      case 'TIME_QUANTUM_EXPIRED':
        this.sched.onQuantum(ev.resource as number);
        break;
      case 'CONTEXT_SWITCH_COMPLETED':
        this.sched.onSwitchComplete(ev.resource as number);
        break;
      case 'IO_COMPLETED':
        this.io.onIoComplete(ev.resource as string, ev.tid!);
        break;
      case 'DISK_DISPATCH':
        this.io.onDispatch();
        break;
      case 'DISK_COMPLETED':
        this.io.onDiskComplete();
        break;
      case 'AGING_TICK':
        this.sched.onAgingTick();
        break;
      case 'PRIORITY_BOOST':
        this.sched.onBoost();
        break;
      case 'METRICS_SAMPLED':
        this.sample();
        this.queue.push('METRICS_SAMPLED', s.now + s.config.sampleInterval, { background: true });
        break;
    }
    return ev;
  }

  /** Process everything due up to and including `time`, then move the clock there. */
  advanceTo(time: Time, maxEvents = Infinity): number {
    let n = 0;
    for (let e = this.queue.peek(); e && e.time <= time; e = this.queue.peek()) {
      if (n >= maxEvents) return n;
      this.step();
      n++;
    }
    this.s.now = Math.max(this.s.now, time);
    return n;
  }

  /** Headless execution: run until no real work is pending. Returns the number of events processed. */
  run(limits: { maxEvents?: number; maxTime?: Time } = {}): number {
    const { maxEvents = 5_000_000, maxTime = Infinity } = limits;
    let n = 0;
    while (this.queue.hasForegroundWork()) {
      const next = this.queue.peek()!;
      if (next.time > maxTime) break;
      if (n >= maxEvents) throw new Error(`run exceeded ${maxEvents} events`);
      this.step();
      n++;
    }
    return n;
  }

  private sample(): void {
    if (!this.rec.enabled) return;
    const { s } = this;
    let busy = 0;
    let switching = 0;
    for (const c of s.cpus) {
      const open = s.now - c.since;
      busy += c.busy + (c.phase === 'run' ? open : 0);
      switching += c.switching + (c.phase === 'switch' ? open : 0);
    }
    const span = s.config.sampleInterval * s.cpus.length;
    const count = (...st: string[]) => {
      let n = 0;
      for (const t of s.threads.values()) if (st.includes(t.state)) n++;
      return n;
    };
    this.rec.samples.push({
      time: s.now,
      step: s.step,
      cpu: Math.max(0, busy - this.sampler.cpuBusy) / span,
      switching: Math.max(0, switching - this.sampler.switching) / span,
      ready: count('READY'),
      running: count('RUNNING'),
      waiting: count('WAITING'),
      suspended: count('SUSPENDED_READY', 'SUSPENDED_WAITING'),
      framesUsed: s.memory.frames.filter((f) => f.pid !== null).length,
      pageFaults: s.counters.pageFaults,
      memoryRefs: s.counters.memoryRefs,
      diskBusy: s.disk.busy + (s.disk.current ? s.now - s.disk.current.startedAt : 0),
      diskQueue: s.disk.queue.length + (s.disk.current ? 1 : 0),
      contextSwitches: s.counters.contextSwitches,
      tlbHits: s.counters.tlbHits,
      tlbLookups: s.counters.tlbHits + s.counters.tlbMisses,
    });
    this.sampler.cpuBusy = busy;
    this.sampler.switching = switching;
  }
}
