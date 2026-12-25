import { EVENT_PRIORITY, type SimEvent, type SimEventType } from './EventTypes';

/** Plain data so the pending queue is captured by structuredClone along with the rest of the state. */
export interface EventQueueState {
  heap: SimEvent[];
  /** Live events by id. An event in the heap but not here was cancelled and is skipped when popped. */
  pending: Map<number, SimEvent>;
  nextSeq: number;
  /** Live events that represent real work, i.e. not sampling or aging. */
  foreground: number;
}

export function createEventQueue(): EventQueueState {
  return { heap: [], pending: new Map(), nextSeq: 1, foreground: 0 };
}

function before(a: SimEvent, b: SimEvent): boolean {
  if (a.time !== b.time) return a.time < b.time;
  if (a.priority !== b.priority) return a.priority < b.priority;
  return a.seq < b.seq;
}

/**
 * Binary min-heap ordered by (time, priority, seq).
 * push and pop are O(log n), peek is O(1) amortised, cancel is O(1) by lazy deletion.
 */
export class EventQueue {
  constructor(private readonly q: EventQueueState) {}

  get size(): number {
    return this.q.pending.size;
  }

  push(
    type: SimEventType,
    time: number,
    extra: Omit<SimEvent, 'id' | 'seq' | 'type' | 'time' | 'priority'> = {},
  ): number {
    if (!Number.isFinite(time)) throw new Error(`Event ${type} scheduled at a non-finite time`);
    const seq = this.q.nextSeq++;
    const ev: SimEvent = { ...extra, id: seq, seq, type, time, priority: EVENT_PRIORITY[type] };
    this.q.pending.set(ev.id, ev);
    if (!ev.background) this.q.foreground++;
    const h = this.q.heap;
    h.push(ev);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!before(h[i], h[p])) break;
      [h[i], h[p]] = [h[p], h[i]];
      i = p;
    }
    return ev.id;
  }

  cancel(id: number | null | undefined): boolean {
    if (id == null) return false;
    const ev = this.q.pending.get(id);
    if (!ev) return false;
    this.q.pending.delete(id);
    if (!ev.background) this.q.foreground--;
    // Rebuild when dead entries dominate, so heavy cancellation cannot grow the heap without bound.
    if (this.q.heap.length > 64 && this.q.heap.length > this.q.pending.size * 4) this.compact();
    return true;
  }

  peek(): SimEvent | undefined {
    const h = this.q.heap;
    while (h.length && !this.q.pending.has(h[0].id)) this.removeTop();
    return h[0];
  }

  pop(): SimEvent | undefined {
    const top = this.peek();
    if (!top) return undefined;
    this.removeTop();
    this.q.pending.delete(top.id);
    if (!top.background) this.q.foreground--;
    return top;
  }

  hasForegroundWork(): boolean {
    return this.q.foreground > 0;
  }

  /** Live events in firing order (for inspection only). */
  list(limit = 20): SimEvent[] {
    return [...this.q.pending.values()].sort((a, b) => (before(a, b) ? -1 : 1)).slice(0, limit);
  }

  private removeTop(): void {
    const h = this.q.heap;
    const last = h.pop()!;
    if (h.length === 0) return;
    h[0] = last;
    this.siftDown(0);
  }

  private siftDown(i: number): void {
    const h = this.q.heap;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < h.length && before(h[l], h[m])) m = l;
      if (r < h.length && before(h[r], h[m])) m = r;
      if (m === i) return;
      [h[i], h[m]] = [h[m], h[i]];
      i = m;
    }
  }

  private compact(): void {
    this.q.heap = this.q.heap.filter((e) => this.q.pending.has(e.id));
    for (let i = (this.q.heap.length >> 1) - 1; i >= 0; i--) this.siftDown(i);
  }
}
