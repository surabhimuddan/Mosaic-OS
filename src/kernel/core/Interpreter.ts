import type { Kernel } from './Kernel';
import { plural } from './text';
import type { Cpu, Instr, Thread } from './types';

type Outcome = 'next' | 'off-cpu';

const SYSCALLS: Partial<Record<Instr['op'], string>> = {
  IO: 'ioctl',
  DISK: 'ioctl',
  SLEEP: 'sleep',
  ACQUIRE: 'lock',
  RELEASE: 'unlock',
  WAIT: 'sem_wait',
  SIGNAL: 'sem_post',
  ALLOCATE: 'allocate',
  FREE: 'free',
  FORK: 'fork',
  EXEC: 'exec',
  WAIT_CHILD: 'wait',
  SEND: 'send',
  RECV: 'recv',
  OPEN: 'open',
  READ: 'read',
  WRITE: 'write',
  CLOSE: 'close',
  YIELD: 'yield',
  WAIT_INPUT: 'read',
  EXIT: 'exit',
};

// catches programs that never let time pass
const ZERO_TIME_LIMIT = 20000;

export const isSyscall = (i: Instr): boolean => i.op in SYSCALLS;

// An instruction first uses up its cpu cost (and can be preempted), then takes
// effect in one go.
export class Interpreter {
  constructor(private readonly k: Kernel) {}

  cost(i: Instr): number {
    switch (i.op) {
      case 'COMPUTE':
        return i.ms;
      case 'READ_SHARED':
      case 'WRITE_SHARED':
      case 'ADD':
        return 1;
      case 'MEM':
        return 0;
      default:
        return this.k.s.config.syscallCost;
    }
  }

  execute(cpu: Cpu): void {
    const { s } = this.k;
    const t = this.k.thread(cpu.tid!);
    for (let guard = 0; ; guard++) {
      if (guard > ZERO_TIME_LIMIT) {
        this.k.procs.terminate(
          t.pid,
          'killed: runaway zero-time instruction loop',
        );
        return;
      }
      const ins = t.program[t.pc];
      if (!ins) {
        this.k.procs.exitThread(t, 'finished its program');
        return;
      }
      t.remaining ??= this.cost(ins);
      cpu.mode = isSyscall(ins) ? 'kernel' : 'user';
      if (t.remaining > 0) {
        cpu.burstEvent = this.k.queue.push(
          'CPU_BURST_COMPLETE',
          s.now + t.remaining,
          {
            tid: t.tid,
            resource: cpu.id,
          },
        );
        return;
      }
      if (this.apply(t, ins) === 'off-cpu') return;
    }
  }

  onBurstComplete(cpuId: number): void {
    const cpu = this.k.s.cpus[cpuId];
    cpu.burstEvent = null;
    this.k.sched.settle(cpu);
    const t = this.k.thread(cpu.tid!);
    const ins = t.program[t.pc];
    if (ins.op === 'COMPUTE')
      this.k.emit(
        'CPU_BURST_COMPLETE',
        `${this.k.procs.tlabel(t)} finished ${ins.ms} ms of computation`,
        {
          pid: t.pid,
          tid: t.tid,
          resource: cpu.id,
        },
      );
    this.execute(cpu);
  }

  private syscall(
    t: Thread,
    ins: Instr,
    args: string,
    action: string,
    ret: string,
  ): void {
    this.k.s.counters.syscalls++;
    this.k.emit(
      'SYSTEM_CALL',
      `${this.k.procs.tlabel(t)}: ${SYSCALLS[ins.op]}(${args}) = ${ret}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: SYSCALLS[ins.op],
        data: {
          call: SYSCALLS[ins.op],
          args,
          action,
          ret,
          path: 'user → kernel → user',
        },
      },
    );
  }

  private apply(t: Thread, ins: Instr): Outcome {
    const { k } = this;
    const { s } = k;
    const next = (): Outcome => {
      k.procs.advance(t);
      return 'next';
    };

    switch (ins.op) {
      case 'COMPUTE':
        return next();

      case 'MEM': {
        const r = k.mem.access(t, ins.addr, ins.write ?? false);
        return r === 'ok' ? next() : 'off-cpu'; // pc stays the same on a fault, so the reference is retried
      }

      case 'IO': {
        const device = ins.device ?? 'io';
        this.syscall(
          t,
          ins,
          `${device}, ${ins.ms} ms`,
          `queue a ${device} request and block the caller`,
          'pending',
        );
        k.procs.advance(t);
        k.io.request(t, device, ins.ms);
        return 'off-cpu';
      }

      case 'DISK':
        this.syscall(
          t,
          ins,
          `disk, cylinder ${ins.cylinder}`,
          'queue a disk request and block the caller',
          'pending',
        );
        k.procs.advance(t);
        k.io.diskRequest(
          t,
          [{ cylinder: ins.cylinder, write: ins.write ?? false }],
          `cylinder ${ins.cylinder}`,
        );
        return 'off-cpu';

      case 'SLEEP':
        this.syscall(
          t,
          ins,
          `${ins.ms} ms`,
          'arm a timer and block the caller',
          '0',
        );
        k.procs.advance(t);
        k.io.sleep(t, ins.ms);
        return 'off-cpu';

      case 'READ_SHARED': {
        const v = s.shared.get(ins.name) ?? 0;
        t.regs[ins.reg] = v;
        k.emit(
          'SHARED_READ',
          `${k.procs.tlabel(t)} read ${ins.name} = ${v} into ${ins.reg}`,
          {
            pid: t.pid,
            tid: t.tid,
            resource: ins.name,
            data: { value: v },
          },
        );
        return next();
      }
      case 'WRITE_SHARED': {
        const v = Number(t.regs[ins.reg] ?? 0);
        const old = s.shared.get(ins.name) ?? 0;
        s.shared.set(ins.name, v);
        k.emit(
          'SHARED_WRITE',
          `${k.procs.tlabel(t)} wrote ${ins.name} = ${v} (was ${old})`,
          {
            pid: t.pid,
            tid: t.tid,
            resource: ins.name,
            data: { value: v, old },
          },
        );
        return next();
      }
      case 'ADD':
        t.regs[ins.reg] = Number(t.regs[ins.reg] ?? 0) + ins.value;
        return next();

      case 'ACQUIRE': {
        // the lock is handed over on wake-up, so pc can move on now
        this.syscall(t, ins, ins.name, 'take the mutex, or queue for it', '0');
        k.procs.advance(t);
        return k.sync.acquire(t, ins.name) ? 'next' : 'off-cpu';
      }
      case 'RELEASE':
        this.syscall(
          t,
          ins,
          ins.name,
          'release the mutex and wake the first waiter',
          '0',
        );
        if (!k.sync.release(t, ins.name)) return 'off-cpu';
        return next();
      case 'WAIT':
        this.syscall(t, ins, ins.name, 'decrement, or block at zero', '0');
        k.procs.advance(t);
        return k.sync.wait(t, ins.name) ? 'next' : 'off-cpu';
      case 'SIGNAL':
        this.syscall(t, ins, ins.name, 'wake a waiter, or increment', '0');
        k.sync.signal(t, ins.name);
        return next();

      case 'ALLOCATE': {
        const base = k.mem.grow(t.pid, ins.pages);
        t.regs.alloc = base;
        this.syscall(
          t,
          ins,
          plural(ins.pages, 'page'),
          base < 0 ? 'refused: backing store full' : 'extend the address space',
          String(base),
        );
        return next();
      }
      case 'FREE': {
        const n = k.mem.shrink(t.pid, ins.pages);
        this.syscall(
          t,
          ins,
          plural(ins.pages, 'page'),
          'release the highest pages',
          String(n),
        );
        return next();
      }

      case 'FORK': {
        const me = k.proc(t.pid);
        k.procs.advance(t); // parent and child both continue after the fork
        let child = -1;
        try {
          child = k.procs.spawn({
            name: ins.name ?? `${me.name}`,
            program: ins.child ?? t.program,
            pages: me.pages,
            priority: me.priority,
            queueClass: me.queueClass,
            parent: me.pid,
          }).pid;
        } catch (e) {
          k.emit('SYSTEM_ERROR', `fork failed: ${(e as Error).message}`, {
            pid: t.pid,
          });
        }
        if (child > 0 && !ins.child) {
          const ct = k.thread(k.proc(child).threads[0]);
          ct.pc = t.pc;
          ct.regs = { ...t.regs, fork: 0 };
          k.procs.recomputeTail(ct);
        }
        t.regs.fork = child;
        this.syscall(
          t,
          ins,
          '',
          'copy the PCB and address space',
          `${child} (0 in the child)`,
        );
        return 'next';
      }
      case 'EXEC': {
        this.syscall(t, ins, ins.name, 'replace the program image', '0');
        k.proc(t.pid).name = ins.name;
        t.program = ins.program.map((i) => ({ ...i }));
        t.pc = 0;
        t.remaining = null;
        k.procs.recomputeTail(t);
        return 'next';
      }
      case 'WAIT_CHILD': {
        const me = k.proc(t.pid);
        const kids = me.children
          .map((c) => s.processes.get(c))
          .filter((c) => c !== undefined);
        const zombie = kids.find((c) => c.completedAt !== null && !c.reaped);
        k.procs.advance(t);
        if (zombie) {
          k.procs.reapChild(t, zombie);
          this.syscall(
            t,
            ins,
            '',
            `collect the exit status of zombie ${zombie.name}`,
            String(zombie.pid),
          );
          return 'next';
        }
        if (!kids.some((c) => c.completedAt === null)) {
          t.regs.wait = -1;
          this.syscall(t, ins, '', 'there is no child to wait for', '-1');
          return 'next';
        }
        this.syscall(t, ins, '', 'block until a child exits', 'pending');
        k.procs.block(t, { reason: 'child' }, 'waiting for a child to exit');
        return 'off-cpu';
      }

      case 'SEND':
        this.syscall(
          t,
          ins,
          `${ins.channel}, "${ins.data}"`,
          'copy the message into the channel',
          ins.nonblocking ? 'non-blocking' : '0',
        );
        k.procs.advance(t);
        return k.ipc.send(t, ins.channel, ins.data, ins.nonblocking ?? false)
          ? 'next'
          : 'off-cpu';
      case 'RECV':
        this.syscall(
          t,
          ins,
          ins.channel,
          'copy the oldest message to the caller',
          ins.nonblocking ? 'non-blocking' : '0',
        );
        k.procs.advance(t);
        return k.ipc.receive(t, ins.channel, ins.nonblocking ?? false)
          ? 'next'
          : 'off-cpu';

      case 'OPEN': {
        const r = k.files.open(t, ins.path, ins.create ?? false);
        this.syscall(
          t,
          ins,
          `"${ins.path}"`,
          'resolve the path and add an open-file entry',
          r.message,
        );
        return next();
      }
      case 'READ':
      case 'WRITE': {
        const r =
          ins.op === 'READ' ? k.files.read(t) : k.files.write(t, ins.content);
        this.syscall(t, ins, `fd ${t.regs.fd ?? '?'}`, r.action, r.message);
        k.procs.advance(t);
        if (!r.blocks.length) return 'next';
        k.io.diskRequest(
          t,
          r.blocks.map((b) => ({
            cylinder: k.files.cylinderOf(b),
            write: ins.op === 'WRITE',
          })),
          r.action,
          'file',
        );
        return 'off-cpu';
      }
      case 'CLOSE':
        this.syscall(
          t,
          ins,
          `fd ${t.regs.fd ?? '?'}`,
          'drop the open-file entry',
          k.files.close(t) ? '0' : '-1',
        );
        return next();

      case 'YIELD': {
        this.syscall(
          t,
          ins,
          '',
          'move the caller to the back of the ready queue',
          '0',
        );
        k.procs.advance(t);
        const cpu = k.sched.cpuOf(t.tid)!;
        k.sched.leaveCpu(cpu, 'yielded');
        k.sched.makeReady(t, 'yielded the CPU');
        return 'off-cpu';
      }

      case 'WAIT_INPUT':
        this.trim(t);
        k.procs.advance(t);
        if (t.pendingInput > 0) {
          t.pendingInput--;
          this.syscall(t, ins, 'stdin', 'input was already buffered', 'event');
          return 'next';
        }
        this.syscall(
          t,
          ins,
          'stdin',
          'block until the user does something',
          'pending',
        );
        k.procs.block(t, { reason: 'input' }, 'waiting for user input');
        return 'off-cpu';

      case 'EXIT':
        this.syscall(
          t,
          ins,
          String(ins.code ?? 0),
          'release all resources',
          'does not return',
        );
        k.procs.terminate(t.pid, 'exited normally', ins.code ?? 0);
        return 'off-cpu';
    }
  }

  // apps keep getting work, so drop what already ran
  private trim(t: Thread): void {
    if (t.pc > 256) {
      t.program = t.program.slice(t.pc);
      t.pc = 0;
    }
  }
}
