import { plural } from '../core/text';
import type { DiskAlgorithmId } from '../core/SystemConfig';

export interface DiskPick {
  /** Index into the pending list. */
  index: number;
  /** Cylinders the head visits after its current position, ending at the request. */
  path: number[];
  direction: 1 | -1;
  distance: number;
  reason: string;
}

export interface DiskGeometry {
  min: number;
  max: number;
}

export const DISK_NAMES: Record<DiskAlgorithmId, string> = {
  fcfs: 'FCFS',
  sstf: 'SSTF',
  scan: 'SCAN',
  cscan: 'C-SCAN',
  look: 'LOOK',
  clook: 'C-LOOK',
};

const travel = (head: number, path: number[]) => {
  let d = 0;
  let at = head;
  for (const p of path) {
    d += Math.abs(p - at);
    at = p;
  }
  return d;
};

/**
 * Choose the next request for a moving-head disk. `pending` is in arrival order.
 *
 * Conventions (also in docs/DISK_SCHEDULING.md):
 *  - SCAN and C-SCAN travel to the physical end before reversing or returning, and that travel counts.
 *  - The circular return sweep of C-SCAN (end to end) and C-LOOK (extreme to extreme request) counts.
 *  - A request at the head's own cylinder is served at once, whatever the direction.
 *  - SSTF ties go to the request in the current direction of travel, then to the earlier arrival.
 *  - The head stops at the last request; it never sweeps an empty queue.
 */
export function pickNext(
  algorithm: DiskAlgorithmId,
  pending: readonly number[],
  head: number,
  direction: 1 | -1,
  geo: DiskGeometry,
): DiskPick {
  if (pending.length === 0) throw new Error('No pending disk requests');
  const at = (index: number, path: number[], dir: 1 | -1, reason: string): DiskPick => ({
    index,
    path,
    direction: dir,
    distance: travel(head, path),
    reason,
  });
  const nearest = (indices: number[]) =>
    indices.reduce((b, i) => (Math.abs(pending[i] - head) < Math.abs(pending[b] - head) ? i : b));
  const all = pending.map((_, i) => i);
  const towards = (dir: 1 | -1) => (c: number) => (dir === 1 ? c >= head : c <= head);

  if (algorithm === 'fcfs') {
    const c = pending[0];
    const dir = c === head ? direction : c > head ? 1 : -1;
    return at(0, [c], dir, 'it has been waiting longest');
  }
  if (algorithm === 'sstf') {
    const dist = Math.min(...pending.map((c) => Math.abs(c - head)));
    const tied = all.filter((i) => Math.abs(pending[i] - head) === dist);
    const i = tied.find((k) => towards(direction)(pending[k])) ?? tied[0];
    const c = pending[i];
    return at(
      i,
      [c],
      c === head ? direction : c > head ? 1 : -1,
      `it is the closest, ${plural(dist, 'cylinder')} away`,
    );
  }

  const word = direction === 1 ? 'higher' : 'lower';
  const ahead = all.filter((i) => towards(direction)(pending[i]));
  if (ahead.length) {
    const i = nearest(ahead);
    return at(
      i,
      [pending[i]],
      direction,
      `it is the next request in the current direction (towards ${word} cylinders)`,
    );
  }

  const end = direction === 1 ? geo.max : geo.min;
  const start = direction === 1 ? geo.min : geo.max;
  if (algorithm === 'scan' || algorithm === 'look') {
    const back = (direction * -1) as 1 | -1;
    const i = nearest(all);
    return algorithm === 'scan'
      ? at(
          i,
          end === head ? [pending[i]] : [end, pending[i]],
          back,
          `nothing is left towards ${word} cylinders, so the head runs to cylinder ${end} and reverses`,
        )
      : at(
          i,
          [pending[i]],
          back,
          `nothing is left towards ${word} cylinders, so the head reverses immediately`,
        );
  }
  // Circular variants: jump back and keep serving in the same direction.
  const i = all.reduce((b, k) =>
    (direction === 1 ? pending[k] < pending[b] : pending[k] > pending[b]) ? k : b,
  );
  if (algorithm === 'cscan') {
    const path = [end, start, pending[i]].filter((c, k, a) => c !== (k === 0 ? head : a[k - 1]));
    return at(
      i,
      path,
      direction,
      `nothing is left towards ${word} cylinders, so the head runs to ${end}, returns to ${start} and continues`,
    );
  }
  return at(
    i,
    [pending[i]],
    direction,
    `nothing is left towards ${word} cylinders, so the head returns to the furthest request, ${pending[i]}`,
  );
}

export interface DiskStep {
  cylinder: number;
  from: number;
  path: number[];
  distance: number;
  total: number;
  arrival: number;
  startedAt: number;
  finishedAt: number;
  wait: number;
  reason: string;
}

export interface DiskRunInput {
  requests: { cylinder: number; arrival?: number }[];
  head: number;
  direction: 1 | -1;
  min: number;
  max: number;
  /** Seek model: time = perCylinder * distance (+ startup when the head moves) + service. */
  msPerCylinder?: number;
  startupMs?: number;
  serviceMs?: number;
}

export interface DiskRunResult {
  algorithm: DiskAlgorithmId;
  steps: DiskStep[];
  order: number[];
  /** Every cylinder the head visits, including endpoints: the polyline of the movement chart. */
  track: number[];
  totalMovement: number;
  averageMovement: number;
  totalSeekMs: number;
  averageWaitMs: number;
  maxWaitMs: number;
}

/** Serve a whole request list with one algorithm. The live kernel's disk uses the same pickNext. */
export function simulateDisk(algorithm: DiskAlgorithmId, input: DiskRunInput): DiskRunResult {
  const { min, max } = input;
  if (min >= max) throw new Error('The maximum cylinder must exceed the minimum');
  if (input.head < min || input.head > max) throw new Error(`The head must start between ${min} and ${max}`);
  for (const r of input.requests)
    if (!Number.isInteger(r.cylinder) || r.cylinder < min || r.cylinder > max)
      throw new Error(`Cylinder ${r.cylinder} is outside ${min}–${max}`);
  const perCyl = input.msPerCylinder ?? 1;
  const startup = input.startupMs ?? 0;
  const service = input.serviceMs ?? 0;

  const future = input.requests.map((r) => ({ cylinder: r.cylinder, arrival: r.arrival ?? 0 }));
  future.sort((a, b) => a.arrival - b.arrival); // stable: simultaneous requests keep their input order
  const pending: typeof future = [];
  let head = input.head;
  let direction = input.direction;
  let now = 0;
  let total = 0;
  let seek = 0;
  const steps: DiskStep[] = [];
  const track = [head];
  while (future.length || pending.length) {
    while (future.length && future[0].arrival <= now) pending.push(future.shift()!);
    if (!pending.length) {
      now = future[0].arrival;
      continue;
    }
    const p = pickNext(
      algorithm,
      pending.map((r) => r.cylinder),
      head,
      direction,
      { min, max },
    );
    const [req] = pending.splice(p.index, 1);
    const seekMs = p.distance ? startup + p.distance * perCyl : 0;
    total += p.distance;
    seek += seekMs;
    steps.push({
      cylinder: req.cylinder,
      from: head,
      path: p.path,
      distance: p.distance,
      total,
      arrival: req.arrival,
      startedAt: now,
      finishedAt: now + seekMs + service,
      wait: now - req.arrival,
      reason: `Serve ${req.cylinder}: ${p.reason}.`,
    });
    now += seekMs + service;
    head = req.cylinder;
    direction = p.direction;
    track.push(...p.path);
  }
  const n = steps.length;
  return {
    algorithm,
    steps,
    order: steps.map((s) => s.cylinder),
    track,
    totalMovement: total,
    averageMovement: n ? total / n : 0,
    totalSeekMs: seek,
    averageWaitMs: n ? steps.reduce((a, s) => a + s.wait, 0) / n : 0,
    maxWaitMs: Math.max(0, ...steps.map((s) => s.wait)),
  };
}
