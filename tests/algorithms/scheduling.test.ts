import { describe, expect, it } from 'vitest';
import {
  SCHEDULERS,
  type SchedulerId,
} from '../../src/kernel/core/SystemConfig';
import { createRng, nextInt } from '../../src/kernel/core/RandomGenerator';
import { runCpuLab, type JobSpec } from '../../src/kernel/scheduling/CpuLab';
import { bruteForce, bruteForceIo } from './reference-scheduler';

const jobs = (
  ...rows: [arrival: number, burst: number, priority?: number][]
): JobSpec[] =>
  rows.map(([arrival, burst, priority], i) => ({
    name: `P${i + 1}`,
    arrival,
    bursts: [burst],
    priority,
  }));
const wait = (r: ReturnType<typeof runCpuLab>) =>
  r.processes.map((p) => p.waiting);
const bars = (r: ReturnType<typeof runCpuLab>) =>
  r.gantt
    .map((g) => `${g.kind === 'run' ? g.name : g.kind}:${g.start}-${g.end}`)
    .join(' ');

describe('golden cases', () => {
  const spec = jobs([0, 5], [0, 3], [0, 1]);

  it('FCFS: P1 P2 P3, waits 0 5 8, average 13/3', () => {
    const r = runCpuLab(spec, { scheduler: 'fcfs' });
    expect(r.order).toEqual(['P1', 'P2', 'P3']);
    expect(wait(r)).toEqual([0, 5, 8]);
    expect(r.system.avgWaiting).toBeCloseTo(13 / 3, 12);
  });

  it('SJF: P3 P2 P1, average 5/3', () => {
    const r = runCpuLab(spec, { scheduler: 'sjf' });
    expect(r.order).toEqual(['P3', 'P2', 'P1']);
    expect(r.system.avgWaiting).toBeCloseTo(5 / 3, 12);
  });

  it('SRTF on the classic 8/4/9/5 problem averages 6.5', () => {
    const r = runCpuLab(jobs([0, 8], [1, 4], [2, 9], [3, 5]), {
      scheduler: 'srtf',
    });
    expect(bars(r)).toBe('P1:0-1 P2:1-5 P4:5-10 P1:10-17 P3:17-26');
    expect(r.system.avgWaiting).toBe(6.5);
  });

  it('RR q=4 on 24/3/3 averages 17/3', () => {
    const r = runCpuLab(jobs([0, 24], [0, 3], [0, 3]), {
      scheduler: 'rr',
      quantum: 4,
    });
    expect(wait(r)).toEqual([6, 4, 7]);
    // nobody else is ready, so P1 gets one long bar
    expect(bars(r)).toBe('P1:0-4 P2:4-7 P3:7-10 P1:10-30');
  });

  it('priority (lower number wins) on the classic five-process problem averages 8.2', () => {
    const r = runCpuLab(
      jobs([0, 10, 3], [0, 1, 1], [0, 2, 4], [0, 1, 5], [0, 5, 2]),
      {
        scheduler: 'priority',
      },
    );
    expect(r.order).toEqual(['P2', 'P5', 'P1', 'P3', 'P4']);
    expect(r.system.avgWaiting).toBeCloseTo(8.2, 12);
  });

  it('the opposite priority convention reverses the choice', () => {
    const r = runCpuLab(jobs([0, 4, 1], [0, 4, 9]), {
      scheduler: 'priority',
      priorityOrder: 'higher',
    });
    expect(r.order).toEqual(['P2', 'P1']);
  });

  it('preemptive priority takes the CPU on arrival; the non-preemptive form does not', () => {
    const w = jobs([0, 6, 3], [2, 2, 1]);
    expect(bars(runCpuLab(w, { scheduler: 'priority-preemptive' }))).toBe(
      'P1:0-2 P2:2-4 P1:4-8',
    );
    expect(bars(runCpuLab(w, { scheduler: 'priority' }))).toBe('P1:0-6 P2:6-8');
  });

  it('HRRN picks the highest (w+s)/s', () => {
    // At t=3 B alone; at t=9: C (5+4)/4=2.25, D (3+5)/5=1.6, E (1+2)/2=1.5
    const r = runCpuLab(jobs([0, 3], [2, 6], [4, 4], [6, 5], [8, 2]), {
      scheduler: 'hrrn',
    });
    expect(r.order).toEqual(['P1', 'P2', 'P3', 'P5', 'P4']);
  });

  it('MLFQ demotes CPU hogs through 4, 8 and FCFS levels', () => {
    const r = runCpuLab(jobs([0, 20], [0, 3]), {
      scheduler: 'mlfq',
      levelQuanta: [4, 8, 0],
    });
    expect(bars(r)).toBe('P1:0-4 P2:4-7 P1:7-23');
    expect(
      r.log
        .filter((e) => e.type === 'QUEUE_LEVEL_CHANGED')
        .map((e) => e.data!.level),
    ).toEqual([1, 2]);
  });

  it('MLQ: a class-0 arrival preempts class 1, which then resumes', () => {
    const w: JobSpec[] = [
      { name: 'batch', arrival: 0, bursts: [6], queueClass: 1 },
      { name: 'inter', arrival: 2, bursts: [3], queueClass: 0 },
    ];
    expect(bars(runCpuLab(w, { scheduler: 'mlq' }))).toBe(
      'batch:0-2 inter:2-5 batch:5-9',
    );
  });

  it('aging bounds the wait of a low-priority process', () => {
    const hogs = Array.from({ length: 20 }, (_, i) => ({
      name: `H${i}`,
      arrival: i * 5,
      bursts: [5],
      priority: 1,
    }));
    const w: JobSpec[] = [
      { name: 'low', arrival: 0, bursts: [5], priority: 8 },
      ...hogs,
    ];
    const low = (s: SchedulerId) =>
      runCpuLab(w, { scheduler: s, agingInterval: 5 }).processes[0].waiting;
    expect(low('priority-preemptive')).toBe(100);
    expect(low('priority-aging')).toBeLessThan(60);
  });
});

describe('edge conventions', () => {
  it('records idle time before a late arrival and between arrivals', () => {
    const r = runCpuLab(jobs([2, 3], [8, 1]), { scheduler: 'fcfs' });
    expect(bars(r)).toBe('idle:0-2 P1:2-5 idle:5-8 P2:8-9');
    expect(r.system.idle).toBe(5);
    expect(r.system.utilization).toBeCloseTo(4 / 9, 12);
  });

  it('an arrival at the instant a quantum expires queues ahead of the preempted process', () => {
    const r = runCpuLab(jobs([0, 4], [2, 2]), { scheduler: 'rr', quantum: 2 });
    expect(bars(r)).toBe('P1:0-2 P2:2-4 P1:4-6');
  });

  it('a burst that ends exactly on the quantum is a completion, not a preemption', () => {
    const r = runCpuLab(jobs([0, 4], [0, 4]), { scheduler: 'rr', quantum: 4 });
    expect(r.processes.map((p) => p.preemptions)).toEqual([0, 0]);
  });

  it('SRTF ties do not preempt', () => {
    expect(bars(runCpuLab(jobs([0, 6], [2, 4]), { scheduler: 'srtf' }))).toBe(
      'P1:0-6 P2:6-10',
    );
  });

  it('charges context switches only between different processes, never the first dispatch', () => {
    const r = runCpuLab(jobs([0, 4], [0, 4]), {
      scheduler: 'rr',
      quantum: 2,
      contextSwitchCost: 1,
    });
    expect(bars(r)).toBe(
      'P1:0-2 switch:2-3 P2:3-5 switch:5-6 P1:6-8 switch:8-9 P2:9-11',
    );
    expect(r.system.contextSwitches).toBe(3);
    expect(r.system.switching).toBe(3);
    expect(r.system.busy + r.system.idle + r.system.switching).toBe(
      r.system.elapsed,
    );
  });

  it('keeps I/O out of waiting time', () => {
    const r = runCpuLab(
      [
        { name: 'A', arrival: 0, bursts: [2, 10, 2] },
        { name: 'B', arrival: 0, bursts: [6] },
      ],
      { scheduler: 'fcfs' },
    );
    const [a] = r.processes;
    expect(bars(r)).toBe('A:0-2 B:2-8 idle:8-12 A:12-14');
    expect(a).toMatchObject({
      waiting: 0,
      blocked: 10,
      cpu: 4,
      turnaround: 14,
    });
  });

  it('two cores run two processes at once and never the same one twice', () => {
    const r = runCpuLab(jobs([0, 4], [0, 4], [0, 4]), {
      scheduler: 'fcfs',
      cores: 2,
    });
    expect(r.system.elapsed).toBe(8);
    expect(r.gantt.filter((g) => g.name === 'P2')[0].cpu).toBe(1);
  });

  it('rejects malformed problems', () => {
    expect(() => runCpuLab([])).toThrow(/at least one/);
    expect(() => runCpuLab(jobs([0, 0]))).toThrow(/burst/);
    expect(() => runCpuLab(jobs([-1, 2]))).toThrow(/arrival/);
    expect(() =>
      runCpuLab([{ name: 'x', arrival: 0, bursts: [1, 2] }]),
    ).toThrow(/odd/);
  });
});

describe('differential test against an independent tick-by-tick simulator', () => {
  const covered: SchedulerId[] = [
    'fcfs',
    'sjf',
    'srtf',
    'rr',
    'priority',
    'priority-preemptive',
    'hrrn',
  ];
  it.each(covered)('%s agrees on 300 random workloads', (scheduler) => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = createRng(seed);
      const w = jobs(
        ...Array.from(
          { length: nextInt(r, 1, 7) },
          () =>
            [nextInt(r, 0, 12), nextInt(r, 1, 9), nextInt(r, 1, 4)] as [
              number,
              number,
              number,
            ],
        ),
      );
      const quantum = nextInt(r, 1, 5);
      const got = runCpuLab(w, { scheduler, quantum }).processes.map(
        (p) => p.completion,
      );
      expect(got, `seed ${seed}, q=${quantum}, ${JSON.stringify(w)}`).toEqual(
        bruteForce(w, scheduler, quantum),
      );
    }
  });

  const withIo = ['fcfs', 'rr', 'srtf', 'mlq', 'mlfq'] as const;
  it.each(withIo)(
    '%s agrees on 300 random workloads with I/O and queue classes',
    (scheduler) => {
      for (let seed = 1; seed <= 300; seed++) {
        const r = createRng(seed * 31);
        const w: JobSpec[] = Array.from(
          { length: nextInt(r, 1, 6) },
          (_, i) => ({
            name: `P${i}`,
            arrival: nextInt(r, 0, 10),
            bursts: Array.from({ length: 2 * nextInt(r, 0, 3) + 1 }, () =>
              nextInt(r, 1, 9),
            ),
            queueClass: nextInt(r, 0, 2),
          }),
        );
        const quanta = [nextInt(r, 1, 5), nextInt(r, 4, 9), 0];
        const got = runCpuLab(w, {
          scheduler,
          quantum: quanta[0],
          levelQuanta: quanta,
        }).processes.map((p) => p.completion);
        expect(
          got,
          `seed ${seed}, quanta ${quanta}, ${JSON.stringify(w)}`,
        ).toEqual(bruteForceIo(w, scheduler, quanta));
      }
    },
  );
});

it('every policy completes every process and conserves CPU time', () => {
  for (const scheduler of SCHEDULERS)
    for (let seed = 1; seed <= 25; seed++) {
      const r = createRng(seed * 7919);
      const w: JobSpec[] = Array.from({ length: 6 }, (_, i) => ({
        name: `P${i}`,
        arrival: nextInt(r, 0, 20),
        bursts: [nextInt(r, 1, 9), nextInt(r, 1, 9), nextInt(r, 1, 9)],
        priority: nextInt(r, 1, 5),
        queueClass: nextInt(r, 0, 2),
      }));
      const res = runCpuLab(w, {
        scheduler,
        contextSwitchCost: seed % 3,
        cores: 1 + (seed % 2),
      });
      expect(res.system.unfinished).toBe(0);
      expect(res.system.busy).toBe(
        w.reduce((a, j) => a + j.bursts[0] + j.bursts[2], 0),
      );
    }
});
