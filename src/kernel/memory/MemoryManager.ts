import { plural } from '../core/text';
import type { Kernel } from '../core/Kernel';
import type { Frame, PageLoad, PageTableEntry, Pid, Thread, Tid } from '../core/types';
import { chooseVictim } from './ReplacementPolicy';

/**
 * Demand-paged virtual memory with global replacement.
 *
 * A fault blocks the thread, frees a frame if necessary (writing a dirty victim back first), reads the
 * page from the backing store, then makes the thread ready to retry the same instruction. The loaded
 * page stays pinned until that retry, so two processes can never steal each other's page forever.
 */
export class MemoryManager {
  constructor(private readonly k: Kernel) {}

  private get m() {
    return this.k.s.memory;
  }

  tick(): number {
    return ++this.m.useCounter;
  }

  static frame(id: number, kernel: boolean): Frame {
    return {
      id,
      loadedAt: 0,
      lastUsed: 0,
      referenced: false,
      frequency: 0,
      pid: null,
      page: null,
      dirty: false,
      kernel,
      busy: false,
      pinnedBy: null,
    };
  }

  private slotsLeft(): number {
    return this.m.freeSlots.length + this.k.s.config.swapSlots - this.m.nextSlot;
  }

  /** Throws unless the backing store can hold `pages` more pages. */
  reserve(pages: number): void {
    if (!Number.isInteger(pages) || pages < 0) throw new Error('page count must be a non-negative integer');
    if (pages > this.slotsLeft())
      throw new Error(
        `not enough virtual memory: ${pages} pages requested, ${this.slotsLeft()} left in the backing store`,
      );
  }

  createSpace(pid: Pid, pages: number): void {
    this.m.tables.set(pid, []);
    if (pages > 0) this.grow(pid, pages);
  }

  private newEntry(): PageTableEntry {
    const slot = this.m.freeSlots.pop() ?? this.m.nextSlot++;
    return { present: false, frame: null, dirty: false, referenced: false, slot };
  }

  /** Extend an address space. Returns the first new virtual address, or -1. */
  grow(pid: Pid, pages: number): number {
    if (pages > this.slotsLeft()) return -1;
    const table = this.m.tables.get(pid)!;
    const first = table.length;
    for (let i = 0; i < pages; i++) table.push(this.newEntry());
    const p = this.k.proc(pid);
    p.pages = table.length;
    p.peakPages = Math.max(p.peakPages, p.pages);
    this.k.emit(
      'MEMORY_ALLOCATED',
      `${this.k.procs.label(pid)} gained ${plural(pages, 'virtual page')}; frames are assigned on first use`,
      { pid, data: { pages, total: table.length } },
    );
    return first * this.k.s.config.pageSize;
  }

  /** Release the highest pages of an address space. */
  shrink(pid: Pid, pages: number): number {
    const table = this.m.tables.get(pid)!;
    let n = 0;
    while (n < pages && table.length) {
      const page = table.length - 1;
      if (this.m.loads.some((l) => l.pid === pid && l.page === page)) break;
      const e = table.pop()!;
      if (e.frame !== null) this.releaseFrame(this.m.frames[e.frame]);
      this.invalidate(pid, page);
      this.m.freeSlots.push(e.slot);
      n++;
    }
    this.k.proc(pid).pages = table.length;
    this.k.emit('MEMORY_RELEASED', `${this.k.procs.label(pid)} released ${plural(n, 'page')}`, {
      pid,
      data: { pages: n },
    });
    this.serveFrameWaiters();
    return n;
  }

  /** Process exit: return every frame and slot. Page loads already on the disk finish into a free frame. */
  destroySpace(pid: Pid): number {
    const table = this.m.tables.get(pid);
    if (!table) return 0;
    let frames = 0;
    for (const e of table) {
      if (e.frame !== null) {
        this.releaseFrame(this.m.frames[e.frame]);
        frames++;
      }
      this.m.freeSlots.push(e.slot);
    }
    this.m.tables.delete(pid);
    this.m.tlb = this.m.tlb.filter((x) => x.pid !== pid);
    for (const l of [...this.m.loads]) if (l.pid === pid) this.abandon(l);
    if (table.length)
      this.k.emit(
        'MEMORY_RELEASED',
        `${this.k.procs.label(pid)} returned ${plural(frames, 'frame')} and ${plural(table.length, 'page')}`,
        { pid, data: { frames, pages: table.length } },
      );
    this.serveFrameWaiters();
    return frames;
  }

  /** Nobody wants this page any more. Free the frame now if its request is still queued. */
  private abandon(l: PageLoad): void {
    l.waiters = [];
    if (l.stage === 'page-in' && this.k.io.cancelPaging(l.frame)) {
      this.m.loads = this.m.loads.filter((x) => x !== l);
      this.releaseFrame(this.m.frames[l.frame]);
    }
  }

  private releaseFrame(f: Frame): void {
    f.pid = null;
    f.page = null;
    f.dirty = false;
    f.referenced = false;
    f.frequency = 0;
    f.pinnedBy = null;
    f.busy = false;
  }

  private invalidate(pid: Pid, page: number): void {
    this.m.tlb = this.m.tlb.filter((x) => x.pid !== pid || x.page !== page);
  }

  onContextSwitch(from: Tid | null, to: Thread): void {
    const prev = from === null ? null : this.k.s.threads.get(from);
    // Threads of one process share an address space, so switching between them keeps the TLB.
    if (!this.k.s.config.tlbAsid && prev?.pid !== to.pid) this.m.tlb = [];
  }

  /** Translate and touch one address. 'blocked' means a page fault was started. */
  access(t: Thread, addr: number, write: boolean): 'ok' | 'blocked' | 'killed' {
    const { s } = this.k;
    const { pageSize, tlbEntries, tlbNs, memoryNs } = s.config;
    const table = this.m.tables.get(t.pid)!;
    const page = Math.floor(addr / pageSize);
    const offset = addr % pageSize;
    const who = this.k.procs.tlabel(t);
    const base = { pid: t.pid, tid: t.tid, resource: page };
    if (addr < 0 || page >= table.length) {
      this.k.emit(
        'SEGMENTATION_FAULT',
        `${who} referenced address ${addr}, outside its ${plural(table.length, 'page')}`,
        { ...base, data: { addr, page, pages: table.length } },
      );
      this.k.procs.terminate(t.pid, `segmentation fault at address ${addr}`, 139);
      return 'killed';
    }
    // Counted on the first attempt only: the retry after a fault is the same reference.
    if (!t.faulting) {
      s.counters.memoryRefs++;
      this.k.proc(t.pid).memoryRefs++;
      this.k.emit(
        'PAGE_REQUESTED',
        `${who} ${write ? 'writes' : 'reads'} address ${addr}: page ${page}, offset ${offset}`,
        { ...base, data: { addr, page, offset, write } },
      );
    }

    const entry = table[page];
    let frameId: number;
    const cached = tlbEntries > 0 ? this.m.tlb.find((x) => x.pid === t.pid && x.page === page) : undefined;
    if (cached) {
      s.counters.tlbHits++;
      s.counters.accessNs += tlbNs + memoryNs;
      cached.lastUsed = this.tick();
      frameId = cached.frame;
      this.k.emit('TLB_HIT', `TLB hit: page ${page} → frame ${frameId}`, {
        ...base,
        data: { frame: frameId },
      });
    } else {
      if (tlbEntries > 0) {
        s.counters.tlbMisses++;
        s.counters.accessNs += tlbNs;
        this.k.emit('TLB_MISS', `TLB miss for page ${page}; walking the page table`, base);
      }
      s.counters.accessNs += memoryNs; // page table read
      if (!entry.present) {
        this.fault(t, page);
        return 'blocked';
      }
      frameId = entry.frame!;
      s.counters.accessNs += memoryNs;
      if (tlbEntries > 0) {
        if (this.m.tlb.length >= tlbEntries) {
          const key = s.config.tlbPolicy === 'lru' ? 'lastUsed' : 'loadedAt';
          const v = this.m.tlb.reduce((a, b) => (b[key] < a[key] ? b : a));
          this.m.tlb = this.m.tlb.filter((x) => x !== v);
        }
        const now = this.tick();
        this.m.tlb.push({ pid: t.pid, page, frame: frameId, lastUsed: now, loadedAt: now });
      }
    }

    const f = this.m.frames[frameId];
    f.lastUsed = this.tick();
    f.referenced = true;
    f.frequency++;
    entry.referenced = true;
    if (write) f.dirty = entry.dirty = true;
    t.faulting = false;
    if (f.pinnedBy === t.tid) {
      f.pinnedBy = null;
      this.serveFrameWaiters();
    }
    return 'ok';
  }

  private fault(t: Thread, page: number): void {
    const { s } = this.k;
    if (!t.faulting) {
      s.counters.pageFaults++;
      this.k.proc(t.pid).pageFaults++;
      t.faulting = true;
    }
    this.k.emit(
      'PAGE_FAULT',
      `Page fault: ${this.k.procs.tlabel(t)} needs page ${page}, which is not in memory`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: page,
        data: { page, slot: this.m.tables.get(t.pid)![page].slot, freeFrames: this.freeFrames().length },
      },
    );
    this.resolve(t, page);
  }

  private freeFrames(): Frame[] {
    return this.m.frames.filter((f) => !f.kernel && f.pid === null && !f.busy);
  }

  /** Find a frame for a faulting thread and start the I/O, or queue the thread for a frame. */
  private resolve(t: Thread, page: number): void {
    const park = (reason: 'page-fault' | 'free-frame', why: string) => {
      if (t.state === 'RUNNING') this.k.procs.block(t, { reason, target: page }, why);
      else if (t.wait) t.wait = { ...t.wait, reason };
    };
    const inFlight = this.m.loads.find((l) => l.pid === t.pid && l.page === page);
    if (inFlight) {
      inFlight.waiters.push(t.tid);
      park('page-fault', `page ${page} is already being loaded`);
      return;
    }
    let f = this.freeFrames()[0];
    let writeBack: { pid: Pid; page: number; slot: number } | null = null;
    if (!f) {
      const candidates = this.m.frames.filter(
        (x) => !x.kernel && !x.busy && x.pinnedBy === null && x.pid !== null,
      );
      if (!candidates.length) {
        this.m.frameWaiters.push({ tid: t.tid, page });
        park('free-frame', 'every frame is pinned or has I/O in flight');
        return;
      }
      const before = candidates.map((x) => ({
        frame: x.id,
        pid: x.pid,
        page: x.page,
        loadedAt: x.loadedAt,
        lastUsed: x.lastUsed,
        frequency: x.frequency,
        referenced: x.referenced,
      }));
      const { replacement } = this.k.s.config;
      const choice = chooseVictim(replacement, candidates, {
        hand: this.m.clockHand,
        frameCount: this.m.frames.length,
        rng: this.k.s.rng,
        tick: () => this.tick(),
      });
      this.m.clockHand = choice.hand;
      f = this.m.frames[choice.frame];
      writeBack = this.evict(f, {
        policy: replacement,
        reason: choice.reason,
        candidates: before,
        wantedBy: this.k.procs.tlabel(t),
        wantedPage: page,
      });
    }
    f.pid = t.pid;
    f.page = page;
    f.busy = true;
    const load: PageLoad = {
      frame: f.id,
      pid: t.pid,
      page,
      waiters: [t.tid],
      stage: writeBack ? 'write-back' : 'page-in',
    };
    this.m.loads.push(load);
    park('page-fault', `waiting for page ${page} to be read into frame ${f.id}`);
    if (writeBack) this.k.io.pageOut(writeBack.pid, writeBack.page, writeBack.slot, f.id);
    else this.k.io.pageIn(t.pid, page, this.m.tables.get(t.pid)![page].slot, f.id);
  }

  /** Unmap a resident page. Returns its identity when it must be written back. */
  private evict(
    f: Frame,
    why: Record<string, unknown> & { reason: string },
  ): { pid: Pid; page: number; slot: number } | null {
    const pid = f.pid!;
    const page = f.page!;
    const e = this.m.tables.get(pid)![page];
    const dirty = f.dirty;
    e.present = false;
    e.frame = null;
    e.dirty = false;
    e.referenced = false;
    this.invalidate(pid, page); // stale translations must go before the frame is reused
    this.k.s.counters.evictions++;
    if (dirty) this.k.s.counters.dirtyEvictions++;
    this.m.lastEviction = { page, pid, frame: f.id, time: this.k.s.now };
    this.k.emit(
      'PAGE_EVICTED',
      `Page ${page} of ${this.k.procs.label(pid)} evicted from frame ${f.id}: ${why.reason}`,
      { pid, resource: page, data: { ...why, page, frame: f.id, dirty } },
    );
    this.releaseFrame(f);
    if (!dirty) return null;
    this.k.emit(
      'PAGE_WRITEBACK',
      `Page ${page} of ${this.k.procs.label(pid)} is dirty and must be written to slot ${e.slot}`,
      { pid, resource: page, data: { slot: e.slot } },
    );
    return { pid, page, slot: e.slot };
  }

  /** The disk finished writing a victim: the frame can now receive the wanted page. */
  onPageOut(frame: number): void {
    const load = this.m.loads.find((l) => l.frame === frame);
    if (!load) return;
    if (!load.waiters.length || !this.m.tables.has(load.pid)) {
      this.m.loads = this.m.loads.filter((l) => l !== load);
      this.releaseFrame(this.m.frames[frame]);
      this.serveFrameWaiters();
      return;
    }
    load.stage = 'page-in';
    this.k.io.pageIn(load.pid, load.page, this.m.tables.get(load.pid)![load.page].slot, frame);
  }

  onPageIn(frame: number): void {
    const load = this.m.loads.find((l) => l.frame === frame);
    if (!load) return;
    this.m.loads = this.m.loads.filter((l) => l !== load);
    const f = this.m.frames[frame];
    const table = this.m.tables.get(load.pid);
    if (!table) {
      this.releaseFrame(f);
      this.serveFrameWaiters();
      return;
    }
    const now = this.tick();
    f.busy = false;
    f.loadedAt = now;
    f.lastUsed = now;
    f.referenced = true;
    f.frequency = 0;
    const e = table[load.page];
    e.present = true;
    e.frame = frame;
    // Pin for the first live waiter so its retry is guaranteed to find the page.
    f.pinnedBy = load.waiters.find((w) => this.k.s.threads.get(w)?.state === 'WAITING') ?? null;
    this.k.emit(
      'PAGE_LOADED',
      `Page ${load.page} of ${this.k.procs.label(load.pid)} loaded into frame ${frame}`,
      { pid: load.pid, resource: load.page, data: { frame, page: load.page } },
    );
    for (const w of load.waiters) this.k.procs.wake(w, `page ${load.page} is now resident`);
    if (f.pinnedBy === null) this.serveFrameWaiters();
  }

  /** A frame became usable: give parked faults another try, in FIFO order. */
  private serveFrameWaiters(): void {
    const parked = this.m.frameWaiters;
    this.m.frameWaiters = [];
    for (const w of parked) {
      const t = this.k.s.threads.get(w.tid);
      if (!t || t.state === 'TERMINATED' || !this.m.tables.has(t.pid)) continue;
      this.resolve(t, w.page);
    }
  }

  unpin(tid: Tid): void {
    let any = false;
    for (const f of this.m.frames)
      if (f.pinnedBy === tid) {
        f.pinnedBy = null;
        any = true;
      }
    this.m.frameWaiters = this.m.frameWaiters.filter((w) => w.tid !== tid);
    if (any) this.serveFrameWaiters();
  }

  /** Medium-term scheduling: push a suspended process out to the backing store. */
  swapOut(pid: Pid): number {
    let n = 0;
    for (const f of this.m.frames) {
      if (f.pid !== pid || f.busy) continue;
      const wb = this.evict(f, { reason: 'its process was suspended', policy: 'swap-out' });
      if (wb) this.k.io.flushPage(wb.pid, wb.slot);
      n++;
    }
    if (n) this.serveFrameWaiters();
    return n;
  }

  /** Grow or shrink physical memory while running. */
  resize(frames: number): void {
    const { s } = this.k;
    if (!Number.isInteger(frames) || frames <= s.config.kernelFrames || frames > 256)
      throw new Error(`frames must be between ${s.config.kernelFrames + 1} and 256`);
    const doomed = this.m.frames.slice(frames);
    if (doomed.some((f) => f.busy || f.pinnedBy !== null))
      throw new Error('a frame that would be removed has I/O in flight; try again in a moment');
    for (const f of doomed) {
      if (f.pid === null) continue;
      const wb = this.evict(f, { reason: 'physical memory was reduced', policy: 'resize' });
      if (wb) this.k.io.flushPage(wb.pid, wb.slot);
    }
    this.m.frames.length = Math.min(this.m.frames.length, frames);
    while (this.m.frames.length < frames)
      this.m.frames.push(MemoryManager.frame(this.m.frames.length, false));
    this.m.clockHand %= frames;
    s.config.frames = frames;
    this.serveFrameWaiters();
  }
}
