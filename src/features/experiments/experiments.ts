import { Kernel } from '../../kernel/core/Kernel';
import {
  createRng,
  nextFloat,
  nextInt,
  type RngState,
} from '../../kernel/core/RandomGenerator';
import {
  DISK_ALGORITHMS,
  SCHEDULERS,
  type SchedulerId,
  type SystemConfig,
} from '../../kernel/core/SystemConfig';
import { plural } from '../../kernel/core/text';
import { makeProgram, type ProgramOptions } from '../../kernel/core/Workloads';
import {
  checkSafety,
  requestResources,
  type BankerState,
} from '../../kernel/deadlock/BankersAlgorithm';
import {
  detectDeadlock,
  recoverByTermination,
  type DetectionInput,
} from '../../kernel/deadlock/Detection';
import { DISK_NAMES, simulateDisk } from '../../kernel/io/DiskScheduler';
import {
  FIT_NAMES,
  FIT_STRATEGIES,
  runFit,
  type MemoryOp,
} from '../../kernel/memory/ContiguousAllocation';
import {
  findBelady,
  simulateReplacement,
  type Reference,
} from '../../kernel/memory/PageReplacement';
import { systemMetrics } from '../../kernel/metrics/MetricsCollector';
import { Recorder } from '../../kernel/metrics/Timeline';
import { POLICIES } from '../../kernel/scheduling';
import { runCpuLab, type JobSpec } from '../../kernel/scheduling/CpuLab';
import { deadlockPair } from '../../kernel/shell/Shell';
import type { Experiment, Row } from './types';

const f1 = (x: number) => x.toFixed(1);
const percent = (x: number) => `${(100 * x).toFixed(1)}%`;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const least = <T>(xs: readonly T[], score: (x: T) => number): T =>
  xs.reduce((a, b) => (score(b) < score(a) ? b : a));

// cpu scheduling

const CPU_WORKLOADS = {
  'CPU-bound': (r: RngState, i: number) => ({
    arrival: i * 3,
    bursts: [nextInt(r, 15, 40)],
  }),
  'I/O-bound': (r: RngState, i: number) => ({
    arrival: i * 3,
    bursts: [
      nextInt(r, 1, 3),
      nextInt(r, 6, 14),
      nextInt(r, 1, 3),
      nextInt(r, 6, 14),
      nextInt(r, 1, 3),
    ],
  }),
  Mixed: (r: RngState, i: number) => ({
    arrival: i * 3,
    bursts:
      i % 2
        ? [nextInt(r, 15, 40)]
        : [nextInt(r, 1, 3), nextInt(r, 6, 14), nextInt(r, 1, 3)],
  }),
  Simultaneous: (r: RngState) => ({ arrival: 0, bursts: [nextInt(r, 1, 24)] }),
  Staggered: (r: RngState, i: number) => ({
    arrival: i * nextInt(r, 8, 14),
    bursts: [nextInt(r, 1, 24)],
  }),
  'One long, many short': (r: RngState, i: number) => ({
    arrival: i ? 1 : 0,
    bursts: [i ? nextInt(r, 1, 4) : 60],
  }),
} satisfies Record<
  string,
  (r: RngState, i: number) => { arrival: number; bursts: number[] }
>;
type CpuWorkload = keyof typeof CPU_WORKLOADS;

function jobs(workload: CpuWorkload, seed: number, n = 10): JobSpec[] {
  const r = createRng(seed);
  return range(n).map((i) => ({
    name: `P${i + 1}`,
    ...CPU_WORKLOADS[workload](r, i),
    priority: nextInt(r, 1, 9),
    queueClass: nextInt(r, 0, 2),
  }));
}

function cpuMetrics(
  js: JobSpec[],
  config: Partial<SystemConfig>,
): Record<string, number> {
  const { system: m, processes } = runCpuLab(js, config);
  const urgent = processes.filter((p) => p.priority <= 3);
  return {
    avgWaiting: m.avgWaiting!,
    avgTurnaround: m.avgTurnaround!,
    avgResponse: m.avgResponse!,
    maxWaiting: m.maxWaiting!,
    contextSwitches: m.contextSwitches,
    utilization: m.utilization,
    overhead: m.overhead,
    urgentWaiting: urgent.length
      ? urgent.reduce((a, p) => a + p.waiting, 0) / urgent.length
      : m.avgWaiting!,
  };
}

const cpuPolicies: Experiment = {
  id: 'A1-policies',
  group: 'A',
  title: 'Ten scheduling policies on six workloads',
  question: 'Which policy suits which kind of work?',
  config: {
    quantum: 4,
    contextSwitchCost: 1,
    cores: 1,
    processes: 10,
    priorities: 'random 1–9, 1 first',
  },
  workload:
    'Ten generated processes per run. The shapes differ in burst length, I/O and arrival pattern.',
  seeds: 30,
  run: (seed) =>
    (Object.keys(CPU_WORKLOADS) as CpuWorkload[]).flatMap((workload) => {
      const js = jobs(workload, seed);
      return SCHEDULERS.map((s) => ({
        workload,
        setting: '',
        algorithm: POLICIES[s].name,
        seed,
        metrics: cpuMetrics(js, {
          scheduler: s,
          quantum: 4,
          contextSwitchCost: 1,
        }),
      }));
    }),
  observe: (find) => {
    const names = SCHEDULERS.map((s) => POLICIES[s].name);
    const best = (metric: string, w: string) =>
      least(names, (n) => find(metric, n, w));
    const convoy = 'One long, many short';
    const io = 'I/O-bound';
    const at = (m: string, s: SchedulerId, w: string) =>
      find(m, POLICIES[s].name, w);
    return [
      `Lowest average waiting time: ${Object.keys(CPU_WORKLOADS)
        .map(
          (w) =>
            `${best('avgWaiting', w)} on ${w} (${f1(find('avgWaiting', best('avgWaiting', w), w))} ms)`,
        )
        .join('; ')}.`,
      `The convoy effect is visible: with one long job ahead of nine short ones, FCFS waits ${f1(at('avgWaiting', 'fcfs', convoy))} ms on average, Round Robin ${f1(at('avgWaiting', 'rr', convoy))} ms and SRTF ${f1(at('avgWaiting', 'srtf', convoy))} ms.`,
      `Round Robin gives a quick first response on CPU-bound work (${f1(at('avgResponse', 'rr', 'CPU-bound'))} ms against ${f1(at('avgResponse', 'fcfs', 'CPU-bound'))} ms for FCFS) but pays with waiting time (${f1(at('avgWaiting', 'rr', 'CPU-bound'))} ms against ${f1(at('avgWaiting', 'fcfs', 'CPU-bound'))} ms).`,
      `On I/O-bound work the policies are close: average waiting runs from ${f1(Math.min(...names.map((n) => find('avgWaiting', n, io))))} to ${f1(Math.max(...names.map((n) => find('avgWaiting', n, io))))} ms, because few processes are ready at once.`,
      `Priorities do what they promise for urgent work: on CPU-bound jobs, processes with priority 1–3 wait ${f1(at('urgentWaiting', 'priority-preemptive', 'CPU-bound'))} ms under preemptive priority and ${f1(at('urgentWaiting', 'fcfs', 'CPU-bound'))} ms under FCFS.`,
    ];
  },
  limitations:
    'SJF, SRTF and HRRN are given exact burst lengths, which a real scheduler must estimate. Only ten processes per run.',
};

const QUANTA = [1, 2, 4, 8, 16, 32, 64];
const quantumSweep: Experiment = {
  id: 'A2-quantum',
  group: 'A',
  title: 'Round Robin quantum',
  question: 'What do small and large quanta cost?',
  config: { scheduler: 'rr', contextSwitchCost: 1, cores: 1, processes: 10 },
  workload:
    'The Mixed workload: half long CPU bursts, half short bursts around I/O.',
  seeds: 30,
  run: (seed) => {
    const js = jobs('Mixed', seed);
    return QUANTA.map((quantum) => ({
      workload: 'Mixed',
      setting: `quantum ${quantum}`,
      algorithm: 'Round Robin',
      seed,
      metrics: cpuMetrics(js, {
        scheduler: 'rr',
        quantum,
        contextSwitchCost: 1,
      }),
    }));
  },
  observe: (find) => {
    const at = (m: string, q: number) =>
      find(m, 'Round Robin', 'Mixed', `quantum ${q}`);
    const bestWait = least(QUANTA, (q) => at('avgWaiting', q));
    const bestResponse = least(QUANTA, (q) => at('avgResponse', q));
    return [
      `A quantum of 1 ms spends ${percent(at('overhead', 1))} of the CPU on switching; 64 ms spends ${percent(at('overhead', 64))}.`,
      `Average waiting is lowest at quantum ${bestWait} (${f1(at('avgWaiting', bestWait))} ms) and average response at quantum ${bestResponse} (${f1(at('avgResponse', bestResponse))} ms).`,
      `Average response is ${f1(at('avgResponse', 64))} ms at quantum 64, where Round Robin behaves like FCFS because no burst is that long.`,
    ];
  },
  limitations:
    'The best quantum depends on this burst distribution and on a 1 ms switch.',
};

const COSTS = [0, 1, 2, 4, 8];
const switchCost: Experiment = {
  id: 'A3-switch-cost',
  group: 'A',
  title: 'Context switch cost',
  question: 'Which policies suffer when switching is expensive?',
  config: { quantum: 4, cores: 1, processes: 10 },
  workload: 'The Mixed workload.',
  seeds: 30,
  run: (seed) => {
    const js = jobs('Mixed', seed);
    return COSTS.flatMap((contextSwitchCost) =>
      (['fcfs', 'rr', 'srtf', 'mlfq'] as const).map((s) => ({
        workload: 'Mixed',
        setting: `switch ${contextSwitchCost} ms`,
        algorithm: POLICIES[s].name,
        seed,
        metrics: cpuMetrics(js, {
          scheduler: s,
          quantum: 4,
          contextSwitchCost,
        }),
      })),
    );
  },
  observe: (find) => {
    const rise = (s: SchedulerId) =>
      find('avgTurnaround', POLICIES[s].name, 'Mixed', 'switch 8 ms') /
      find('avgTurnaround', POLICIES[s].name, 'Mixed', 'switch 0 ms');
    return [
      `Going from a free switch to 8 ms multiplies average turnaround by ${rise('rr').toFixed(2)} for Round Robin, ${rise('mlfq').toFixed(2)} for MLFQ, ${rise('srtf').toFixed(2)} for SRTF and ${rise('fcfs').toFixed(2)} for FCFS.`,
      `At 8 ms per switch, Round Robin with a 4 ms quantum spends ${percent(find('overhead', POLICIES.rr.name, 'Mixed', 'switch 8 ms'))} of the CPU on switching.`,
    ];
  },
  limitations:
    'Real switches also cool the caches, which this model leaves out.',
};

// page replacement

const PAGE_POLICIES = {
  FIFO: 'fifo',
  LRU: 'lru',
  Clock: 'clock',
  Optimal: 'optimal',
} as const;
type PagePolicy = keyof typeof PAGE_POLICIES;
const PAGE_NAMES = Object.keys(PAGE_POLICIES) as PagePolicy[];

const PATTERNS = {
  Sequential: (_r: RngState, i: number) => i % 40,
  Loop: (_r: RngState, i: number) => i % 7,
  Locality: (r: RngState) =>
    nextFloat(r) < 0.85 ? nextInt(r, 0, 4) : nextInt(r, 5, 19),
  Uniform: (r: RngState) => nextInt(r, 0, 19),
  'Moving working set': (r: RngState, i: number) =>
    5 * Math.floor(i / 50) + nextInt(r, 0, 4),
} satisfies Record<string, (r: RngState, i: number) => number>;
type Pattern = keyof typeof PATTERNS;

function references(pattern: Pattern, seed: number, n = 200): Reference[] {
  const r = createRng(seed);
  return range(n).map((i) => ({
    page: PATTERNS[pattern](r, i),
    write: nextFloat(r) < 0.3,
  }));
}
const pageMetrics = (refs: Reference[], frames: number, policy: PagePolicy) => {
  const x = simulateReplacement(refs, frames, PAGE_POLICIES[policy]);
  return {
    faults: x.faults,
    hitRatio: x.hitRatio,
    dirtyEvictions: x.dirtyEvictions,
  };
};

const pagePatterns: Experiment = {
  id: 'B1-patterns',
  group: 'B',
  title: 'Replacement policies on five reference patterns',
  question: 'How much does the access pattern matter?',
  config: { frames: 6, references: 200, writes: '30%' },
  workload:
    '200 references per run. Sequential and Loop are fixed patterns, so only their writes vary by seed.',
  seeds: 30,
  run: (seed) =>
    (Object.keys(PATTERNS) as Pattern[]).flatMap((workload) => {
      const refs = references(workload, seed);
      return PAGE_NAMES.map((algorithm) => ({
        workload,
        setting: '',
        algorithm,
        seed,
        metrics: pageMetrics(refs, 6, algorithm),
      }));
    }),
  observe: (find) => {
    const at = (p: PagePolicy, w: Pattern) => find('faults', p, w);
    return [
      `A loop over seven pages in six frames defeats LRU completely: ${f1(at('LRU', 'Loop'))} faults in 200 references, against ${f1(at('Optimal', 'Loop'))} for Optimal.`,
      `With locality, LRU makes ${f1(at('LRU', 'Locality'))} faults and FIFO ${f1(at('FIFO', 'Locality'))}. Clock lands at ${f1(at('Clock', 'Locality'))}, using a single bit per page.`,
      `Without locality no practical policy helps much: on uniform references FIFO, LRU and Clock make ${f1(at('FIFO', 'Uniform'))}, ${f1(at('LRU', 'Uniform'))} and ${f1(at('Clock', 'Uniform'))} faults.`,
      `Optimal is never beaten, as theory requires. It is a yardstick, because it needs the future.`,
    ];
  },
  limitations: 'Synthetic patterns. One process, no competition for frames.',
};

const FRAMES = [2, 3, 4, 5, 6, 8, 10, 14, 20];
const frameSweep: Experiment = {
  id: 'B2-frames',
  group: 'B',
  title: 'Faults against number of frames',
  question: 'When does more memory stop helping?',
  config: { references: 200, pattern: 'Locality' },
  workload:
    '85% of references go to five hot pages, the rest to fifteen cold ones.',
  seeds: 30,
  run: (seed) => {
    const refs = references('Locality', seed);
    return FRAMES.flatMap((n) =>
      PAGE_NAMES.map((algorithm) => ({
        workload: 'Locality',
        setting: `${n} frames`,
        algorithm,
        seed,
        metrics: pageMetrics(refs, n, algorithm),
      })),
    );
  },
  observe: (find) => {
    const at = (n: number, p: PagePolicy = 'LRU') =>
      find('faults', p, 'Locality', `${n} frames`);
    return [
      `LRU makes ${f1(at(2))} faults with 2 frames, ${f1(at(6))} with 6 and ${f1(at(10))} with 10. The largest gains come before the five hot pages fit.`,
      `With 20 frames every page fits and all policies make the same ${f1(at(20))} faults, one for the first use of each page.`,
    ];
  },
  limitations:
    'The knee sits where it does because this pattern has exactly five hot pages.',
};

const belady: Experiment = {
  id: 'B3-belady',
  group: 'B',
  title: "How common is Belady's anomaly?",
  question: 'How often does an extra frame cause more faults?',
  config: { stringsPerSeed: 1000, references: 30, pages: 5, frames: '1–6' },
  workload: 'Uniform random reference strings of length 30 over 5 pages.',
  seeds: 10,
  run: (seed) => {
    const r = createRng(seed);
    const strings = range(1000).map(() =>
      range(30).map(() => ({ page: nextInt(r, 0, 4) })),
    );
    return PAGE_NAMES.map((algorithm) => ({
      workload: 'Random strings',
      setting: '',
      algorithm,
      seed,
      metrics: {
        anomalyShare:
          strings.filter(
            (s) =>
              findBelady(s, 6, PAGE_POLICIES[algorithm]).anomalies.length > 0,
          ).length / 1000,
      },
    }));
  },
  observe: (find) => {
    const classic = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5].map((page) => ({
      page,
    }));
    const { curve } = findBelady(classic, 4);
    return [
      `The textbook string 1 2 3 4 1 2 5 1 2 3 4 5 gives FIFO ${curve[2].faults} faults with 3 frames and ${curve[3].faults} with 4.`,
      `It is rare by chance: of 10,000 random strings, ${(100 * find('anomalyShare', 'FIFO')).toFixed(2)}% show it under FIFO and ${(100 * find('anomalyShare', 'Clock')).toFixed(2)}% under Clock.`,
      `LRU and Optimal show it in ${(100 * find('anomalyShare', 'LRU')).toFixed(2)}% and ${(100 * find('anomalyShare', 'Optimal')).toFixed(2)}% of cases. They are stack algorithms: the pages held with n frames are always a subset of those held with n + 1.`,
    ];
  },
  limitations: 'The share depends on string length and number of pages.',
};

// contiguous allocation

const SIZES = {
  'Mixed sizes': [10, 180],
  'Mostly small': [8, 60],
  'Mostly large': [80, 220],
} as const;
type SizeMix = keyof typeof SIZES;

function memoryOps(mix: SizeMix, seed: number, n = 200): MemoryOp[] {
  const r = createRng(seed);
  const live: string[] = [];
  return range(n).map((i): MemoryOp => {
    if (live.length > 3 && nextFloat(r) < 0.45)
      return {
        type: 'free',
        id: live.splice(nextInt(r, 0, live.length - 1), 1)[0],
      };
    live.push(`p${i}`);
    return {
      type: 'alloc',
      id: `p${i}`,
      size: nextInt(r, SIZES[mix][0], SIZES[mix][1]),
    };
  });
}

const allocation: Experiment = {
  id: 'C1-fits',
  group: 'C',
  title: 'First, best, worst and next fit',
  question:
    'Which strategy refuses the fewest requests, and what does the search cost?',
  config: {
    memory: '1024 KB',
    unit: '1 KB',
    operations: 200,
    compaction: false,
  },
  workload:
    'Random allocations and releases (45% releases once four blocks are live).',
  seeds: 40,
  run: (seed) =>
    (Object.keys(SIZES) as SizeMix[]).flatMap((workload) => {
      const ops = memoryOps(workload, seed);
      return FIT_STRATEGIES.map((s) => {
        const x = runFit(ops, s, 1024);
        return {
          workload,
          setting: '',
          algorithm: FIT_NAMES[s],
          seed,
          metrics: {
            succeeded: x.succeeded,
            failed: x.failed,
            meanLargestHole:
              x.log.reduce((a, l) => a + l.stats.largestHole, 0) / x.log.length,
            meanExternalFragmentation: x.meanExternalIndex,
            holesExaminedPerRequest: x.probes / (x.succeeded + x.failed),
          },
        };
      });
    }),
  observe: (find) => {
    const names = FIT_STRATEGIES.map((s) => FIT_NAMES[s]);
    return [
      ...(Object.keys(SIZES) as SizeMix[]).map(
        (w) =>
          `${w}: refused requests are ${names.map((n) => `${f1(find('failed', n, w))} (${n})`).join(', ')}.`,
      ),
      `Search effort on mixed sizes: First Fit examines ${f1(find('holesExaminedPerRequest', FIT_NAMES.first, 'Mixed sizes'))} holes per request and Best Fit ${f1(find('holesExaminedPerRequest', FIT_NAMES.best, 'Mixed sizes'))}, which must look at every hole. The gap is small here because a refused request makes every strategy look at all holes.`,
    ];
  },
  limitations:
    'After a refusal the strategies hold different sets of blocks, so later requests meet different memory. That is part of what is being compared, but it adds noise.',
};

// deadlock

// brute force: is there any order in which everyone finishes?
export function safeByBruteForce(
  available: number[],
  allocation: number[][],
  need: number[][],
): boolean {
  const seen = new Set<number>();
  const go = (done: number): boolean => {
    if (done === (1 << need.length) - 1) return true;
    if (seen.has(done)) return false;
    seen.add(done);
    const work = available.map(
      (a, j) =>
        a +
        allocation.reduce((s, row, i) => s + (done & (1 << i) ? row[j] : 0), 0),
    );
    return need.some(
      (row, i) =>
        !(done & (1 << i)) &&
        row.every((x, j) => x <= work[j]) &&
        go(done | (1 << i)),
    );
  };
  return go(0);
}

function bankerState(r: RngState): BankerState {
  const n = nextInt(r, 3, 6);
  const m = nextInt(r, 1, 3);
  const row = (hi: number) => range(m).map(() => nextInt(r, 0, hi));
  const allocation = range(n).map(() => row(2));
  const available = row(3);
  // a claim can't be higher than what exists
  const total = available.map(
    (a, j) => a + allocation.reduce((sum, x) => sum + x[j], 0),
  );
  const max = allocation.map((a) =>
    a.map((x, j) => Math.min(total[j], x + nextInt(r, 0, 5))),
  );
  return { available, allocation, max };
}

const banker: Experiment = {
  id: 'D1-banker',
  group: 'D',
  title: "Banker's algorithm against exhaustive search",
  question: 'Does the safety algorithm ever disagree with trying every order?',
  config: { statesPerSeed: 200, processes: '3–6', resourceTypes: '1–3' },
  workload: 'Random valid allocation states, and one random request in each.',
  seeds: 25,
  run: (seed) => {
    const r = createRng(seed);
    const m = {
      states: 200,
      safe: 0,
      unsafe: 0,
      granted: 0,
      mustWait: 0,
      refusedUnsafe: 0,
      invalid: 0,
      disagreements: 0,
    };
    for (let i = 0; i < 200; i++) {
      const s = bankerState(r);
      const need = (x: BankerState) =>
        x.max.map((row, p) => row.map((v, j) => v - x.allocation[p][j]));
      const safe = checkSafety(s).safe;
      m[safe ? 'safe' : 'unsafe']++;
      if (safe !== safeByBruteForce(s.available, s.allocation, need(s)))
        m.disagreements++;
      const p = nextInt(r, 0, s.allocation.length - 1);
      const v = requestResources(
        s,
        p,
        s.available.map(() => nextInt(r, 0, 2)),
      );
      if (v.kind === 'granted') {
        m.granted++;
        if (
          !safeByBruteForce(
            v.state.available,
            v.state.allocation,
            need(v.state),
          )
        )
          m.disagreements++;
      } else if (v.kind === 'unsafe') {
        m.refusedUnsafe++;
        if (
          safeByBruteForce(v.state.available, v.state.allocation, need(v.state))
        )
          m.disagreements++;
      } else m[v.kind === 'must-wait' ? 'mustWait' : 'invalid']++;
    }
    return [
      {
        workload: 'Random states',
        setting: '',
        algorithm: "Banker's algorithm",
        seed,
        metrics: m,
      },
    ];
  },
  observe: (find) => {
    const at = (m: string) => find(m, "Banker's algorithm");
    return [
      `Per 200 states, ${f1(at('safe'))} were safe and ${f1(at('unsafe'))} unsafe. The safety algorithm disagreed with exhaustive search ${at('disagreements') === 0 ? 'zero times' : `${f1(at('disagreements'))} times`}.`,
      `Of 200 requests, ${f1(at('granted'))} were granted, ${f1(at('mustWait'))} had to wait for resources, ${f1(at('refusedUnsafe'))} were postponed as unsafe and ${f1(at('invalid'))} exceeded the declared maximum.`,
    ];
  },
  limitations:
    'Small systems only, because the exhaustive check grows with 2ⁿ.',
};

const detection: Experiment = {
  id: 'D2-recovery',
  group: 'D',
  title: 'Detection and recovery',
  question: 'How many processes must be ended to break a deadlock?',
  config: {
    statesPerSeed: 200,
    processes: 6,
    resourceTypes: 3,
    victimRule: 'fewest held instances first',
  },
  workload:
    'Random allocation and request matrices, plus the two-lock deadlock on the full kernel.',
  seeds: 25,
  run: (seed) => {
    const r = createRng(seed);
    let deadlocked = 0;
    let members = 0;
    let victims = 0;
    let unresolved = 0;
    let disagreements = 0;
    for (let i = 0; i < 200; i++) {
      const row = (hi: number) => range(3).map(() => nextInt(r, 0, hi));
      const d: DetectionInput = {
        available: row(1),
        allocation: range(6).map(() => row(1)),
        request: range(6).map(() => row(2)),
      };
      const found = detectDeadlock(d).deadlocked;
      const idle = (p: number) => d.allocation[p].every((x) => x === 0);
      // a process that holds nothing can't block the others
      const truth = safeByBruteForce(
        d.available,
        d.allocation,
        d.request.map((q, p) => (idle(p) ? q.map(() => 0) : q)),
      );
      if (truth !== (found.length === 0)) disagreements++;
      if (!found.length) continue;
      deadlocked++;
      members += found.length;
      const fix = recoverByTermination(d);
      victims += fix.victims.length;
      if (detectDeadlock(fix.after).deadlocked.length) unresolved++;
    }
    const k = new Kernel(
      { seed, scheduler: 'rr', quantum: 4 },
      new Recorder({ log: 200, gantt: 10 }),
    );
    for (const spec of deadlockPair()) k.dispatch({ type: 'spawn', spec });
    k.run({ maxEvents: 10_000 });
    const found = k.s.counters.deadlocks;
    k.dispatch({ type: 'recoverDeadlock' });
    k.run({ maxEvents: 10_000 });
    const alive = [...k.s.threads.values()].filter(
      (t) => t.state !== 'TERMINATED',
    ).length;
    return [
      {
        workload: 'Random matrices',
        setting: '',
        algorithm: 'Detect and terminate',
        seed,
        metrics: {
          deadlocked,
          membersPerDeadlock: deadlocked ? members / deadlocked : 0,
          victimsPerDeadlock: deadlocked ? victims / deadlocked : 0,
          unresolved,
          disagreements,
          kernelDeadlocksFound: found,
          kernelThreadsStuckAfterRecovery: alive,
        },
      },
    ];
  },
  observe: (find) => {
    const at = (m: string) => find(m, 'Detect and terminate');
    return [
      `${f1(at('deadlocked'))} of 200 random states were deadlocked, with ${f1(at('membersPerDeadlock'))} processes involved on average. Detection disagreed with exhaustive search ${at('disagreements') === 0 ? 'zero times' : `${f1(at('disagreements'))} times`}.`,
      `Ending ${at('victimsPerDeadlock').toFixed(2)} processes on average was enough. ${at('unresolved') === 0 ? 'No state stayed deadlocked after recovery.' : `${f1(at('unresolved'))} states stayed deadlocked.`}`,
      `On the full kernel, the two-lock program caused ${at('kernelDeadlocksFound')} detected deadlock per run and ${at('kernelThreadsStuckAfterRecovery') === 0 ? 'nothing was left stuck after recovery' : 'threads were left stuck after recovery'}.`,
    ];
  },
  limitations:
    'The victim rule is greedy, so the number of victims is not proven minimal. Lost work is not priced.',
};

// disk scheduling

const DISK_PATTERNS = {
  Random: (r: RngState) => nextInt(r, 0, 199),
  Clustered: (r: RngState, i: number) =>
    i % 10 === 0 ? nextInt(r, 0, 199) : nextInt(r, 90, 120),
  Sequential: (_r: RngState, i: number) => 20 + i * 3,
  'Near both ends': (r: RngState) =>
    nextFloat(r) < 0.5 ? nextInt(r, 0, 15) : nextInt(r, 184, 199),
} satisfies Record<string, (r: RngState, i: number) => number>;

const disk: Experiment = {
  id: 'E1-disk',
  group: 'E',
  title: 'Six disk algorithms on four request patterns',
  question: 'How far does the head travel, and who waits longest?',
  config: {
    cylinders: 200,
    head: 80,
    direction: 'up',
    msPerCylinder: 1,
    serviceMs: 2,
    requests: 40,
    arrivals: 'one every 10 ms',
  },
  workload: '40 requests that arrive while earlier ones are being served.',
  seeds: 40,
  run: (seed) =>
    (Object.keys(DISK_PATTERNS) as (keyof typeof DISK_PATTERNS)[]).flatMap(
      (workload) => {
        const r = createRng(seed);
        const requests = range(40).map((i) => ({
          cylinder: DISK_PATTERNS[workload](r, i),
          arrival: i * 10,
        }));
        return DISK_ALGORITHMS.map((a) => {
          const x = simulateDisk(a, {
            requests,
            head: 80,
            direction: 1,
            min: 0,
            max: 199,
            serviceMs: 2,
          });
          return {
            workload,
            setting: '',
            algorithm: DISK_NAMES[a],
            seed,
            metrics: {
              headMovement: x.totalMovement,
              averageWait: x.averageWaitMs,
              longestWait: x.maxWaitMs,
            },
          };
        });
      },
    ),
  observe: (find) => {
    const at = (m: string, a: (typeof DISK_ALGORITHMS)[number], w = 'Random') =>
      find(m, DISK_NAMES[a], w);
    return [
      `On random requests the head travels ${f1(at('headMovement', 'fcfs'))} cylinders under FCFS, ${f1(at('headMovement', 'sstf'))} under SSTF and ${f1(at('headMovement', 'look'))} under LOOK.`,
      `Least travel is not the shortest worst case: the longest wait is ${f1(at('longestWait', 'sstf'))} ms under SSTF, ${f1(at('longestWait', 'look'))} ms under LOOK and ${f1(at('longestWait', 'clook'))} ms under C-LOOK.`,
      `Near both ends, LOOK covers ${f1(at('headMovement', 'look', 'Near both ends'))} cylinders and SCAN ${f1(at('headMovement', 'scan', 'Near both ends'))}: turning at the last request instead of at the edge saves little when requests sit at the edge anyway. On random requests the two are ${f1(at('headMovement', 'look'))} and ${f1(at('headMovement', 'scan'))}.`,
      `When requests already arrive in order, the choice hardly matters for travel: FCFS covers ${f1(at('headMovement', 'fcfs', 'Sequential'))} cylinders and SSTF ${f1(at('headMovement', 'sstf', 'Sequential'))}.`,
    ];
  },
  limitations:
    'Seek time is proportional to distance and rotation is a constant. Solid-state drives have no head, so none of this applies to them.',
};

// whole machine

function machine(
  seed: number,
  config: Partial<SystemConfig>,
  programs: ProgramOptions[],
): Record<string, number> {
  const k = new Kernel(
    {
      seed,
      trace: 'off',
      scheduler: 'rr',
      quantum: 4,
      contextSwitchCost: 1,
      ...config,
    },
    new Recorder({ log: 10, gantt: 10 }),
  );
  k.rec.enabled = false;
  const r = createRng(seed);
  programs.forEach((p, i) =>
    k.dispatch({
      type: 'spawn',
      spec: {
        name: `job${i}`,
        pages: p.pages,
        program: makeProgram(r, p),
        priority: nextInt(r, 1, 9),
      },
    }),
  );
  k.run({ maxEvents: 2_000_000 });
  const m = systemMetrics(k.s);
  const c = k.s.counters;
  return {
    makespan: m.elapsed,
    cpuUtilization: m.utilization,
    faultRate: c.memoryRefs ? c.pageFaults / c.memoryRefs : 0,
    pageFaults: c.pageFaults,
    avgTurnaround: m.avgTurnaround!,
    throughputPerSecond: m.throughput * 1000,
    switchOverhead: m.overhead,
  };
}
const program = (o: Partial<ProgramOptions> = {}): ProgramOptions => ({
  burst: 120,
  pages: 8,
  pageSize: 1024,
  ...o,
});
const PLAIN = 'Six processes, 8 pages each';

function sweep(o: {
  id: string;
  title: string;
  question: string;
  config: Record<string, unknown>;
  workload?: string;
  work?: string;
  settings: {
    setting: string;
    algorithm: string;
    config: Partial<SystemConfig>;
    programs?: ProgramOptions[];
  }[];
  observe: Experiment['observe'];
  limitations: string;
}): Experiment {
  const workload = o.workload ?? PLAIN;
  return {
    ...o,
    group: 'F',
    workload: `${workload}. ${o.work ?? '120 ms of CPU work per process'}, one memory reference about every 2 ms.`,
    seeds: 12,
    run: (seed): Row[] =>
      o.settings.map((s) => ({
        workload,
        setting: s.setting,
        algorithm: s.algorithm,
        seed,
        metrics: machine(
          seed,
          s.config,
          s.programs ?? range(6).map(() => program()),
        ),
      })),
  };
}

const RAM = [8, 12, 16, 24, 32, 48];
const ram = sweep({
  id: 'F1-memory',
  title: 'More memory, same work',
  question: 'What does RAM buy, and when does it stop?',
  config: { replacement: 'LRU, Clock and FIFO', diskServiceMs: 4 },
  settings: RAM.flatMap((frames) =>
    (['lru', 'clock', 'fifo'] as const).map((replacement) => ({
      setting: `${frames} frames`,
      algorithm: replacement.toUpperCase(),
      config: { frames, replacement },
    })),
  ),
  observe: (find) => {
    const at = (m: string, n: number, a = 'LRU') =>
      find(m, a, '', `${n} frames`);
    return [
      `With 8 frames for 48 virtual pages the machine finishes in ${f1(at('makespan', 8))} ms at ${percent(at('cpuUtilization', 8))} CPU; with 48 frames in ${f1(at('makespan', 48))} ms at ${percent(at('cpuUtilization', 48))}.`,
      `Doubling memory from 8 to 16 frames cuts LRU faults from ${f1(at('pageFaults', 8))} to ${f1(at('pageFaults', 16))}. From 24 to 48 they go from ${f1(at('pageFaults', 24))} to ${f1(at('pageFaults', 48))}.`,
      `At 16 frames, faults are ${f1(at('pageFaults', 16))} for LRU, ${f1(at('pageFaults', 16, 'CLOCK'))} for Clock and ${f1(at('pageFaults', 16, 'FIFO'))} for FIFO.`,
    ];
  },
  limitations:
    'Replacement is global: any process can lose a frame to any other.',
});

const DISK_MS = [1, 2, 4, 8, 16, 32];
const latency = sweep({
  id: 'F2-disk-latency',
  title: 'A slower disk',
  question: 'How sensitive is a paging machine to disk speed?',
  config: { frames: 16, replacement: 'lru' },
  settings: DISK_MS.map((diskServiceMs) => ({
    setting: `${diskServiceMs} ms per transfer`,
    algorithm: 'LRU',
    config: { frames: 16, diskServiceMs },
  })),
  observe: (find) => {
    const at = (m: string, n: number) =>
      find(m, 'LRU', '', `${n} ms per transfer`);
    return [
      `Raising the transfer time from 1 to 32 ms stretches the run from ${f1(at('makespan', 1))} to ${f1(at('makespan', 32))} ms and drops CPU utilisation from ${percent(at('cpuUtilization', 1))} to ${percent(at('cpuUtilization', 32))}.`,
      `Faults per reference do not grow with it (${percent(at('faultRate', 1))} at 1 ms, ${percent(at('faultRate', 32))} at 32 ms). The run is longer because each fault costs more, not because there are more of them.`,
    ];
  },
  limitations: 'One disk serves paging only, one request at a time.',
});

const SWITCH_MS = [0, 1, 2, 4, 8];
const systemSwitch = sweep({
  id: 'F3-switch-duration',
  title: 'Slower context switches on the whole machine',
  question: 'Do switches still matter when processes also wait for pages?',
  config: { frames: '48 (all pages fit)', quantum: 4 },
  settings: SWITCH_MS.map((contextSwitchCost) => ({
    setting: `switch ${contextSwitchCost} ms`,
    algorithm: 'Round Robin',
    config: { frames: 48, contextSwitchCost },
  })),
  observe: (find) => {
    const at = (m: string, n: number) =>
      find(m, 'Round Robin', '', `switch ${n} ms`);
    return [
      `The run takes ${f1(at('makespan', 0))} ms with free switches and ${f1(at('makespan', 8))} ms at 8 ms each, when ${percent(at('switchOverhead', 8))} of CPU time goes to switching.`,
      `CPU time left for programs falls from ${percent(at('cpuUtilization', 0))} to ${percent(at('cpuUtilization', 8))}.`,
    ];
  },
  limitations:
    'Eight ms is far beyond real hardware, where a switch takes microseconds. It makes the effect visible.',
});

const jobsText = (n: number) => plural(n, 'process', 'processes');
const LEVELS = [1, 2, 3, 4, 6, 8, 12];
const multiprogramming = sweep({
  id: 'F4-multiprogramming',
  title: 'Degree of multiprogramming and thrashing',
  question: 'Does adding processes always keep the CPU busier?',
  config: { frames: 24, replacement: 'lru' },
  workload: 'n processes with 8 pages and occasional I/O',
  settings: LEVELS.map((n) => ({
    setting: jobsText(n),
    algorithm: 'LRU',
    config: { frames: 24 },
    programs: range(n).map(() => program({ ioEvery: 10, ioMs: 12 })),
  })),
  observe: (find) => {
    const at = (m: string, n: number) => find(m, 'LRU', '', jobsText(n));
    const peak = LEVELS.reduce((a, b) =>
      at('cpuUtilization', b) > at('cpuUtilization', a) ? b : a,
    );
    const last = LEVELS[LEVELS.length - 1];
    return [
      `CPU utilisation rises from ${percent(at('cpuUtilization', 1))} with one process to a peak of ${percent(at('cpuUtilization', peak))} with ${peak}, then falls to ${percent(at('cpuUtilization', last))} with ${last}.`,
      `The fall is thrashing: the fault rate goes from ${percent(at('faultRate', peak))} at the peak to ${percent(at('faultRate', last))}, and the processes queue for the disk instead of computing.`,
    ];
  },
  limitations:
    'All processes start together and no working-set control suspends any of them.',
});

const ioMix = sweep({
  id: 'F5-io-and-scheduling',
  title: 'I/O and scheduling together',
  question: 'Which policy keeps both the CPU and the disk busy?',
  config: { frames: '48 (all pages fit)', quantum: 4 },
  workload:
    'Three number crunchers and three processes that use the disk every 4 ms',
  work: '120 ms of CPU work per cruncher and 40 ms per disk user',
  settings: (['fcfs', 'rr', 'srtf', 'mlfq'] as const).map((scheduler) => ({
    setting: '',
    algorithm: POLICIES[scheduler].name,
    config: { frames: 48, scheduler },
    programs: range(6).map((i) =>
      i % 2 ? program({ burst: 40, ioEvery: 4, disk: true }) : program(),
    ),
  })),
  observe: (find) => {
    const names = (['fcfs', 'rr', 'srtf', 'mlfq'] as const).map(
      (s) => POLICIES[s].name,
    );
    const best = least(names, (n) => find('avgTurnaround', n));
    return [
      `Average turnaround is ${names.map((n) => `${f1(find('avgTurnaround', n))} ms (${n})`).join(', ')}. ${best} is lowest.`,
      `The whole batch takes ${names.map((n) => `${f1(find('makespan', n))} ms (${n})`).join(', ')}.`,
    ];
  },
  limitations:
    'SRTF compares the CPU time left before the next I/O, not the remaining total, and is told it exactly.',
});

export const EXPERIMENTS: Experiment[] = [
  cpuPolicies,
  quantumSweep,
  switchCost,
  pagePatterns,
  frameSweep,
  belady,
  allocation,
  banker,
  detection,
  disk,
  ram,
  latency,
  systemSwitch,
  multiprogramming,
  ioMix,
];
