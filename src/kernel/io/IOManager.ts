import { plural } from '../core/text';
import type { Kernel } from '../core/Kernel';
import type { DiskRequest, Pid, Thread, Tid } from '../core/types';
import { DISK_NAMES, pickNext } from './DiskScheduler';

/*
 * io      no contention, requests overlap (the textbook I/O burst)
 * printer one FIFO server
 * disk    one head with a scheduling algorithm
 */
export class IOManager {
  constructor(private readonly k: Kernel) {}

  private interrupt(device: string, what: string, tid?: Tid | null): void {
    this.k.s.counters.interrupts++;
    const t = tid != null ? this.k.s.threads.get(tid) : undefined;
    const extra = { pid: t?.pid, tid: t?.tid, resource: device };
    this.k.emit(
      'INTERRUPT_RAISED',
      `${device} raised an interrupt: ${what}`,
      extra,
    );
    this.k.emit('INTERRUPT_HANDLED', `Handler for ${device}: ${what}`, {
      ...extra,
      data: { device, what },
    });
  }

  request(t: Thread, device: 'io' | 'printer', ms: number): void {
    const { s } = this.k;
    s.counters.ioRequests++;
    this.k.emit(
      'IO_REQUESTED',
      `${this.k.procs.tlabel(t)} requested ${ms} ms of ${device}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: device,
        data: { ms },
      },
    );
    this.k.procs.block(t, { reason: device }, `${device} request of ${ms} ms`);
    if (device === 'io') {
      this.k.emit(
        'IO_STARTED',
        `${device} started for ${this.k.procs.tlabel(t)}`,
        {
          pid: t.pid,
          tid: t.tid,
          resource: device,
        },
      );
      this.k.queue.push('IO_COMPLETED', s.now + ms, {
        pid: t.pid,
        tid: t.tid,
        resource: 'io',
      });
    } else {
      s.printer.queue.push({ tid: t.tid, ms });
      this.startPrinter();
    }
  }

  sleep(t: Thread, ms: number): void {
    this.k.procs.block(t, { reason: 'sleep' }, `sleeping ${ms} ms`);
    this.k.queue.push('IO_COMPLETED', this.k.s.now + ms, {
      pid: t.pid,
      tid: t.tid,
      resource: 'timer',
    });
  }

  private startPrinter(): void {
    const { printer, now } = this.k.s;
    if (printer.current !== null) return;
    const job = printer.queue.shift();
    if (!job) return;
    printer.current = job.tid;
    this.k.emit(
      'IO_STARTED',
      `printer started for ${this.k.procs.tlabel(this.k.thread(job.tid))}`,
      {
        tid: job.tid,
        resource: 'printer',
      },
    );
    printer.event = this.k.queue.push('IO_COMPLETED', now + job.ms, {
      tid: job.tid,
      resource: 'printer',
    });
  }

  onIoComplete(device: string, tid: Tid): void {
    const { printer } = this.k.s;
    if (device === 'printer') {
      printer.current = null;
      printer.event = null;
    }
    const t = this.k.s.threads.get(tid);
    if (t && t.state !== 'TERMINATED') {
      this.interrupt(
        device,
        `request of ${this.k.procs.tlabel(t)} finished`,
        tid,
      );
      this.k.emit(
        'IO_COMPLETED',
        `${device} finished for ${this.k.procs.tlabel(t)}`,
        {
          pid: t.pid,
          tid,
          resource: device,
        },
      );
      this.k.procs.wake(tid, `${device} completed`);
    }
    if (device === 'printer') this.startPrinter();
  }

  // the thread wakes up when all of them are done
  diskRequest(
    t: Thread,
    reqs: { cylinder: number; write: boolean }[],
    label: string,
    purpose: 'thread' | 'file' = 'thread',
  ): void {
    this.k.s.counters.ioRequests += reqs.length;
    t.pendingIo = reqs.length;
    this.k.emit(
      'IO_REQUESTED',
      `${this.k.procs.tlabel(t)} issued ${plural(reqs.length, 'disk request')}: ${label}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: 'disk',
        data: { cylinders: reqs.map((r) => r.cylinder) },
      },
    );
    this.k.procs.block(t, { reason: 'disk' }, `disk: ${label}`);
    for (const r of reqs)
      this.submit({ ...r, purpose, pid: t.pid, tid: t.tid, label });
  }

  // swap uses the upper 40% of the cylinders, files the rest
  private slotCylinder(slot: number): number {
    const { cylinders, swapSlots } = this.k.s.config;
    const base = Math.floor(cylinders * 0.6);
    return base + Math.floor((slot / swapSlots) * (cylinders - base));
  }

  pageIn(pid: Pid, page: number, slot: number, frame: number): void {
    this.submit({
      cylinder: this.slotCylinder(slot),
      write: false,
      purpose: 'page-in',
      pid,
      tid: null,
      frame,
      label: `page ${page} in`,
    });
  }

  pageOut(pid: Pid, page: number, slot: number, frame: number): void {
    this.submit({
      cylinder: this.slotCylinder(slot),
      write: true,
      purpose: 'page-out',
      pid,
      tid: null,
      frame,
      label: `page ${page} out`,
    });
  }

  // write-back nobody waits for
  flushPage(pid: Pid, slot: number): void {
    this.submit({
      cylinder: this.slotCylinder(slot),
      write: true,
      purpose: 'flush',
      pid,
      tid: null,
      label: 'swap-out',
    });
  }

  flushBlocks(
    pid: Pid,
    cylinders: number[],
    write: boolean,
    label: string,
  ): void {
    for (const cylinder of cylinders)
      this.submit({ cylinder, write, purpose: 'flush', pid, tid: null, label });
  }

  private submit(r: Omit<DiskRequest, 'id' | 'submittedAt'>): void {
    const { s } = this.k;
    const d = s.disk;
    const cylinder = Math.max(
      0,
      Math.min(s.config.cylinders - 1, Math.floor(r.cylinder)),
    );
    d.queue.push({ ...r, cylinder, id: d.nextId++, submittedAt: s.now });
    this.kick();
  }

  // start after all requests of this instant are in, so the scheduler sees all
  // of them
  private kick(): void {
    const { s } = this.k;
    if (s.disk.current || s.disk.dispatchPending || !s.disk.queue.length)
      return;
    s.disk.dispatchPending = true;
    this.k.queue.push('DISK_DISPATCH', s.now);
  }

  onDispatch(): void {
    const { s } = this.k;
    const d = s.disk;
    d.dispatchPending = false;
    if (d.current || !d.queue.length) return;
    const algo = s.config.diskAlgorithm;
    const cylinders = d.queue.map((r) => r.cylinder);
    const p = pickNext(algo, cylinders, d.head, d.direction, {
      min: 0,
      max: s.config.cylinders - 1,
    });
    const [req] = d.queue.splice(p.index, 1);
    const service =
      Math.ceil(p.distance / s.config.seekCylindersPerMs) +
      s.config.diskServiceMs;
    d.current = {
      ...req,
      startedAt: s.now,
      finishAt: s.now + service,
      from: d.head,
    };
    d.totalWait += s.now - req.submittedAt;
    d.headMovement += p.distance;
    this.k.emit(
      'IO_STARTED',
      `Disk head ${d.head} → ${req.cylinder} (${p.distance} cylinders) for ${req.label}`,
      {
        pid: req.pid ?? undefined,
        tid: req.tid ?? undefined,
        resource: 'disk',
        data: {
          algorithm: DISK_NAMES[algo],
          head: d.head,
          chosen: req.cylinder,
          pending: cylinders,
          reason: p.reason,
          distance: p.distance,
          direction: p.direction,
          service,
          waited: s.now - req.submittedAt,
        },
      },
    );
    d.direction = p.direction;
    this.k.queue.push('DISK_COMPLETED', s.now + service, { resource: req.id });
  }

  onDiskComplete(): void {
    const { s } = this.k;
    const d = s.disk;
    const r = d.current!;
    d.current = null;
    d.head = r.cylinder;
    d.busy += s.now - r.startedAt;
    d.served++;
    this.interrupt(
      'disk',
      `${r.label} at cylinder ${r.cylinder} finished`,
      r.tid,
    );
    this.k.emit(
      'IO_COMPLETED',
      `Disk finished ${r.write ? 'writing' : 'reading'} cylinder ${r.cylinder} (${r.label})`,
      {
        pid: r.pid ?? undefined,
        tid: r.tid ?? undefined,
        resource: 'disk',
        data: { purpose: r.purpose },
      },
    );
    if (r.purpose === 'page-in') this.k.mem.onPageIn(r.frame!);
    else if (r.purpose === 'page-out') this.k.mem.onPageOut(r.frame!);
    else if (r.tid !== null) {
      const t = s.threads.get(r.tid);
      if (t && t.state !== 'TERMINATED' && --t.pendingIo === 0)
        this.k.procs.wake(t.tid, `${r.label} finished`);
    }
    this.kick();
  }

  // false if the disk is already working on it
  cancelPaging(frame: number): boolean {
    const d = this.k.s.disk;
    const i = d.queue.findIndex(
      (r) => r.purpose === 'page-in' && r.frame === frame,
    );
    if (i < 0) return false;
    d.queue.splice(i, 1);
    return true;
  }

  // a request already in service finishes and gets ignored
  forget(tid: Tid): void {
    const { s } = this.k;
    s.disk.queue = s.disk.queue.filter(
      (r) => r.tid !== tid || r.purpose === 'flush',
    );
    s.printer.queue = s.printer.queue.filter((r) => r.tid !== tid);
    if (s.printer.current === tid) {
      this.k.queue.cancel(s.printer.event);
      s.printer.current = null;
      s.printer.event = null;
      this.startPrinter();
    }
  }
}
