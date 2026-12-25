import type { SchedulerId } from '../../src/kernel/core/SystemConfig';
import type { JobSpec } from '../../src/kernel/scheduling/CpuLab';

/**
 * A deliberately naive one-millisecond-at-a-time scheduler that shares no code with the kernel.
 * CPU-only workloads, no overheads. Returns completion times.
 */
export function bruteForce(jobs: JobSpec[], policy: SchedulerId, quantum: number): number[] {
  const left = jobs.map((j) => j.bursts[0]);
  const done = jobs.map(() => 0);
  const queue: number[] = [];
  let running = -1;
  let used = 0;
  for (let t = 0; left.some((x) => x > 0); t++) {
    jobs.forEach((j, i) => j.arrival === t && queue.push(i));
    if (running >= 0 && policy === 'rr' && used === quantum) {
      queue.push(running); // after this instant's arrivals
      running = -1;
    }
    const score = (i: number): number => {
      const j = jobs[i];
      if (policy === 'sjf' || policy === 'srtf') return left[i];
      if (policy.startsWith('priority')) return j.priority!;
      if (policy === 'hrrn') return -(t - j.arrival + left[i]) / left[i];
      return 0;
    };
    const best = () => {
      if (policy === 'fcfs' || policy === 'rr') return queue[0];
      return [...queue].sort((a, b) => score(a) - score(b) || jobs[a].arrival - jobs[b].arrival || a - b)[0];
    };
    const take = (i: number) => {
      queue.splice(queue.indexOf(i), 1);
      running = i;
      used = 0;
    };
    if (running < 0 && queue.length) take(best());
    else if (running >= 0 && queue.length && (policy === 'srtf' || policy === 'priority-preemptive')) {
      const b = best();
      if (score(b) < score(running)) {
        queue.push(running);
        take(b);
      }
    }
    if (running >= 0) {
      left[running]--;
      used++;
      if (left[running] === 0) {
        done[running] = t + 1;
        running = -1;
      }
    }
  }
  return done;
}

/**
 * The same idea with I/O and queue levels, again one millisecond at a time and without kernel code.
 * One CPU, no overheads. At one instant: finished CPU bursts, finished I/O, arrivals, expired slices,
 * then the choice.
 */
export function bruteForceIo(
  jobs: JobSpec[],
  policy: 'fcfs' | 'rr' | 'srtf' | 'mlq' | 'mlfq',
  quanta: number[],
): number[] {
  const p = jobs.map((j) => ({
    at: 0,
    left: j.bursts[0],
    level: 0,
    cls: j.queueClass ?? 0,
    used: 0,
    wake: -1,
  }));
  const done = jobs.map(() => -1);
  const queue: number[] = [];
  let running = -1;
  const last = quanta.length - 1;
  const level = (i: number) => (policy === 'mlq' ? p[i].cls : policy === 'mlfq' ? p[i].level : 0);
  const slice = (i: number) =>
    policy === 'fcfs' || policy === 'srtf' ? 0 : quanta[policy === 'rr' ? 0 : Math.min(level(i), last)];
  const rank = (i: number) => (policy === 'srtf' ? p[i].left : level(i));
  const spent = (i: number) => slice(i) > 0 && p[i].used >= slice(i);
  const charge = (i: number) => {
    p[i].used = 0;
    if (policy === 'mlfq') p[i].level = Math.min(p[i].level + 1, last);
  };
  for (let t = 0; done.some((d) => d < 0); t++) {
    if (running >= 0 && p[running].left === 0) {
      const r = running;
      const { bursts } = jobs[r];
      running = -1;
      if (p[r].at === bursts.length - 1) done[r] = t;
      else {
        p[r].wake = t + bursts[p[r].at + 1];
        if (spent(r)) charge(r);
      }
    }
    // I/O that ends together returns in the order in which it was started.
    p.map((x, i) => ({ i, x }))
      .filter(({ x }) => x.wake === t)
      .sort((a, b) => jobs[b.i].bursts[b.x.at + 1] - jobs[a.i].bursts[a.x.at + 1])
      .forEach(({ i, x }) => {
        x.at += 2;
        x.left = jobs[i].bursts[x.at];
        x.wake = -1;
        queue.push(i);
      });
    jobs.forEach((j, i) => j.arrival === t && queue.push(i));
    if (running >= 0 && spent(running)) {
      charge(running);
      const r = running;
      if (queue.some((i) => policy === 'rr' || level(i) <= level(r))) {
        queue.push(r);
        running = -1;
      }
    }
    // SRTF breaks ties by arrival, then process number; the queues are first in, first out.
    const order =
      policy === 'srtf' ? [...queue].sort((a, b) => jobs[a].arrival - jobs[b].arrival || a - b) : queue;
    const best = order.reduce((b, i) => (b < 0 || rank(i) < rank(b) ? i : b), -1);
    if (best >= 0 && (running < 0 || (policy !== 'fcfs' && policy !== 'rr' && rank(best) < rank(running)))) {
      queue.splice(queue.indexOf(best), 1);
      if (running >= 0) queue.push(running);
      running = best;
      if (policy !== 'mlfq') p[best].used = 0;
    }
    if (running >= 0) {
      p[running].left--;
      p[running].used++;
    }
    if (t > 5000) throw new Error('no progress');
  }
  return done;
}
