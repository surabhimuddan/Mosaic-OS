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
