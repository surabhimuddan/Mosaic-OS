import {
  createRng,
  nextInt,
  pick,
  shuffle,
  type RngState,
} from '../../kernel/core/RandomGenerator';
import type {
  DiskAlgorithmId,
  SchedulerId,
} from '../../kernel/core/SystemConfig';
import { Kernel } from '../../kernel/core/Kernel';
import type { Instr } from '../../kernel/core/types';
import {
  checkSafety,
  computeNeed,
  validateSequence,
  type BankerState,
} from '../../kernel/deadlock/BankersAlgorithm';
import {
  detectDeadlock,
  type DetectionInput,
} from '../../kernel/deadlock/Detection';
import {
  directAccessBlocks,
  planAllocation,
} from '../../kernel/filesystem/BlockAllocator';
import { DISK_NAMES, simulateDisk } from '../../kernel/io/DiskScheduler';
import {
  effectiveAccessTime,
  translate,
} from '../../kernel/memory/AddressTranslation';
import {
  FIT_NAMES,
  fitIntoPartitions,
  type FitStrategy,
} from '../../kernel/memory/ContiguousAllocation';
import { simulateReplacement } from '../../kernel/memory/PageReplacement';
import { runCpuLab, type JobSpec } from '../../kernel/scheduling/CpuLab';
import { POLICIES } from '../../kernel/scheduling';
import {
  createSemaphore,
  semSignal,
  semWait,
} from '../../kernel/synchronization/Semaphore';
import { plural } from '../../kernel/core/text';

export const TOPICS = {
  cpu: 'CPU scheduling',
  pages: 'Page replacement',
  allocation: 'Memory allocation',
  translation: 'Address translation',
  tlb: 'TLB access time',
  banker: "Banker's algorithm",
  detection: 'Deadlock detection',
  disk: 'Disk scheduling',
  semaphore: 'Semaphores',
  fork: 'Process creation',
  files: 'File allocation',
} as const;
export type TopicId = keyof typeof TOPICS;

export interface ExamField {
  key: string;
  label: string;
  placeholder: string;
}

export interface Verdict {
  ok: boolean;
  feedback?: string;
}

export type ExamVisual =
  | { type: 'cpu'; jobs: JobSpec[]; scheduler: SchedulerId; quantum: number }
  | {
      type: 'pages';
      refs: number[];
      frames: number;
      policy: 'fifo' | 'lru' | 'optimal';
    }
  | {
      type: 'disk';
      algorithm: DiskAlgorithmId;
      cylinders: number[];
      head: number;
      direction: 1 | -1;
      max: number;
    };

export interface ExamProblem {
  topic: TopicId;
  seed: number;
  title: string;
  statement: string[];
  tables: { caption: string; head: string[]; rows: (string | number)[][] }[];
  fields: ExamField[];
  answers: Record<string, string>;
  check: (key: string, input: string) => Verdict;
  hints: string[];
  solution: string[];
  mistakes: string[];
  visual?: ExamVisual;
}

const parseNumber = (s: string): number | null => {
  const t = s.trim().replace(/,(?=\d{3}\b)/g, '');
  const frac = /^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(t);
  if (frac && Number(frac[2]) !== 0) return Number(frac[1]) / Number(frac[2]);
  return /^-?\d*\.?\d+$/.test(t) ? Number(t) : null;
};

export const parseSequence = (s: string): string[] =>
  s
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);

// decimals (two places are enough) or fractions like 13/3
function checkNumber(
  input: string,
  expected: number,
  traps: [value: number, why: string][] = [],
): Verdict {
  const v = parseNumber(input);
  if (v === null)
    return {
      ok: false,
      feedback: 'Enter a number, or a fraction such as 13/3.',
    };
  const close = (x: number) =>
    Math.abs(v - x) < 0.0051 || (x !== 0 && Math.abs((v - x) / x) < 1e-4);
  if (close(expected)) return { ok: true };
  const trap = traps.find(([x]) => Math.abs(x - expected) > 0.01 && close(x));
  return { ok: false, feedback: trap?.[1] };
}

function checkSequence(input: string, expected: string[]): Verdict {
  const got = parseSequence(input);
  if (got.join() === expected.join()) return { ok: true };
  const i = expected.findIndex((x, k) => got[k] !== x);
  return {
    ok: false,
    feedback:
      i > 0
        ? `Correct up to position ${i}. Look again at what follows ${expected[i - 1]}.`
        : got.length
          ? 'The first entry is already wrong.'
          : 'Enter the sequence separated by spaces.',
  };
}

const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2));
const names = (n: number) => Array.from({ length: n }, (_, i) => `P${i + 1}`);

function cpu(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  const scheduler = pick(r, [
    'fcfs',
    'sjf',
    'srtf',
    'rr',
    'priority',
    'priority-preemptive',
    'hrrn',
  ] as const);
  const quantum = nextInt(r, 2, 4);
  let arrival = 0;
  const jobs: JobSpec[] = names(nextInt(r, 3, 5)).map((name, i) => {
    if (i) arrival += nextInt(r, 0, 3);
    return { name, arrival, bursts: [nextInt(r, 1, 9)], priority: i + 1 };
  });
  const prios = shuffle(
    r,
    jobs.map((_, i) => i + 1),
  );
  jobs.forEach((j, i) => (j.priority = prios[i]));
  const res = runCpuLab(jobs, { scheduler, quantum });
  const withPriority = scheduler.startsWith('priority');
  const { avgWaiting, avgTurnaround } = res.system;
  const order = res.gantt.filter((g) => g.kind === 'run').map((g) => g.name);
  const fromZero =
    res.processes.reduce((a, p) => a + p.completion! - p.burst, 0) /
    jobs.length;
  const cousin: Partial<Record<SchedulerId, SchedulerId>> = {
    srtf: 'sjf',
    sjf: 'srtf',
    priority: 'priority-preemptive',
    'priority-preemptive': 'priority',
  };
  const other = cousin[scheduler];
  const traps: [number, string][] = [
    [
      fromZero,
      'You did not subtract arrival times: waiting = turnaround − burst, and turnaround = completion − arrival.',
    ],
  ];
  if (other)
    traps.push([
      runCpuLab(jobs, { scheduler: other, quantum }).system.avgWaiting!,
      `That is the answer for ${POLICIES[other].name}. Check whether an arrival may preempt.`,
    ]);
  traps.push([avgTurnaround!, 'That is the average turnaround time.']);
  return {
    title: `${POLICIES[scheduler].name}${scheduler === 'rr' ? `, quantum ${quantum} ms` : ''}`,
    statement: [
      `Schedule these processes on one CPU with ${POLICIES[scheduler].name}${scheduler === 'rr' ? ` and a time quantum of ${quantum} ms` : ''}. Context switches take no time.`,
      withPriority
        ? 'A smaller number means a higher priority.'
        : 'Break ties in favour of the earlier arrival, then the lower process number.',
      ...(scheduler === 'rr'
        ? [
            'A process that arrives exactly when a quantum expires enters the queue before the preempted process.',
          ]
        : []),
    ],
    tables: [
      {
        caption: 'Processes (times in ms)',
        head: [
          'Process',
          'Arrival',
          'Burst',
          ...(withPriority ? ['Priority'] : []),
        ],
        rows: jobs.map((j) => [
          j.name,
          j.arrival,
          j.bursts[0],
          ...(withPriority ? [j.priority!] : []),
        ]),
      },
    ],
    fields: [
      {
        key: 'wait',
        label: 'Average waiting time (ms)',
        placeholder: 'e.g. 4.25 or 17/4',
      },
      {
        key: 'tat',
        label: 'Average turnaround time (ms)',
        placeholder: 'e.g. 8.5',
      },
      {
        key: 'order',
        label: 'Gantt chart order',
        placeholder: 'e.g. P1 P2 P1 P3',
      },
    ],
    answers: {
      wait: fmt(avgWaiting!),
      tat: fmt(avgTurnaround!),
      order: order.join(' '),
    },
    check: (k, v) =>
      k === 'wait'
        ? checkNumber(v, avgWaiting!, traps)
        : k === 'tat'
          ? checkNumber(v, avgTurnaround!, [
              [
                avgWaiting!,
                'That is the average waiting time. Turnaround also includes the burst.',
              ],
              [
                res.processes.reduce((a, p) => a + p.completion!, 0) /
                  jobs.length,
                'That is the average completion time. Subtract each arrival time.',
              ],
            ])
          : checkSequence(v, order),
    hints: [
      'Draw a time line. At each decision point list only the processes that have already arrived.',
      `${POLICIES[scheduler].name} compares ${POLICIES[scheduler].criterion}. Decisions happen ${scheduler === 'rr' ? 'when the quantum expires or a process finishes' : POLICIES[scheduler].preemptive ? 'at every arrival and every completion' : 'only when the running process finishes'}.`,
      `The first two bars are ${order.slice(0, 2).join(' then ')}.`,
      `Completion times are ${res.processes.map((p) => `${p.name}: ${p.completion}`).join(', ')}.`,
    ],
    solution: [
      `Gantt chart: ${res.gantt.map((g) => `${g.kind === 'run' ? g.name : g.kind} [${g.start}–${g.end}]`).join(' ')}`,
      ...res.processes.map(
        (p) =>
          `${p.name}: turnaround = ${p.completion} − ${p.arrival} = ${p.turnaround}; waiting = ${p.turnaround} − ${p.burst} = ${p.waiting}`,
      ),
      `Average waiting = (${res.processes.map((p) => p.waiting).join(' + ')}) / ${jobs.length} = ${fmt(avgWaiting!)} ms`,
      `Average turnaround = (${res.processes.map((p) => p.turnaround).join(' + ')}) / ${jobs.length} = ${fmt(avgTurnaround!)} ms`,
    ],
    mistakes: [
      'Forgetting to subtract the arrival time.',
      'Letting a process run before it has arrived.',
      'Preempting under a non-preemptive policy.',
    ],
    visual: { type: 'cpu', jobs, scheduler, quantum },
  };
}

function pages(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  const policy = pick(r, ['fifo', 'lru', 'optimal'] as const);
  const frames = nextInt(r, 3, 4);
  const refs: number[] = [];
  while (refs.length < nextInt(r, 11, 14)) {
    const p = nextInt(r, 0, 6);
    if (p !== refs[refs.length - 1]) refs.push(p);
  }
  const res = simulateReplacement(
    refs.map((page) => ({ page })),
    frames,
    policy,
  );
  const traps = (['fifo', 'lru', 'optimal'] as const)
    .filter((p) => p !== policy)
    .map((p): [number, string] => [
      simulateReplacement(
        refs.map((page) => ({ page })),
        frames,
        p,
      ).faults,
      `That is what ${p === 'optimal' ? 'Optimal' : p.toUpperCase()} would give. Check which page your policy evicts.`,
    ]);
  traps.unshift([
    res.faults - frames,
    'You left out the first faults that fill the empty frames. They count.',
  ]);
  traps.unshift([res.hits, 'That is the number of hits.']);
  const last = res.steps[res.steps.length - 1].frames
    .filter((x) => x !== null)
    .map(String);
  const name = policy === 'optimal' ? 'Optimal' : policy.toUpperCase();
  return {
    title: `${name} with ${frames} frames`,
    statement: [
      `A process has ${frames} frames, all empty at first, and references these pages: ${refs.join(', ')}.`,
      `Apply ${name} page replacement.${policy === 'optimal' ? ' If several pages are never used again, evict the one loaded first.' : ''}`,
    ],
    tables: [],
    fields: [
      { key: 'faults', label: 'Number of page faults', placeholder: 'e.g. 9' },
      { key: 'ratio', label: 'Hit ratio', placeholder: 'e.g. 0.31 or 4/13' },
      {
        key: 'final',
        label: 'Pages in memory at the end (any order)',
        placeholder: 'e.g. 1 3 5',
      },
    ],
    answers: {
      faults: String(res.faults),
      ratio: `${res.hits}/${refs.length}`,
      final: last.join(' '),
    },
    check: (k, v) =>
      k === 'faults'
        ? checkNumber(v, res.faults, traps)
        : k === 'ratio'
          ? checkNumber(v, res.hitRatio, [
              [res.faultRatio, 'That is the fault ratio.'],
              [
                res.hitRatio * 100,
                'Give a ratio between 0 and 1, not a percentage.',
              ],
            ])
          : { ok: parseSequence(v).sort().join() === [...last].sort().join() },
    hints: [
      'Draw one column per reference and write the frame contents under it.',
      `The first ${frames} different pages always fault.`,
      policy === 'fifo'
        ? 'FIFO ignores hits: a hit does not make a page younger.'
        : policy === 'lru'
          ? 'On each hit, mark that page as the most recent.'
          : 'Look to the right in the string: evict the page whose next use is furthest away.',
      `The first eviction removes page ${res.steps.find((s) => s.victim !== null)?.victim ?? 'none'}.`,
    ],
    solution: [
      ...res.steps.map(
        (s) =>
          `${s.page}: ${s.hit ? 'hit ' : 'FAULT'}  [${s.frames.map((f) => f ?? '–').join(' ')}]${s.victim !== null ? `  evicts ${s.victim}` : ''}`,
      ),
      `Faults = ${res.faults}, hits = ${res.hits}, hit ratio = ${res.hits}/${refs.length} = ${res.hitRatio.toFixed(3)}`,
    ],
    mistakes: [
      'Not counting the compulsory faults.',
      'Treating a hit as a new arrival under FIFO.',
      'Looking backwards instead of forwards for Optimal.',
    ],
    visual: { type: 'pages', refs, frames, policy },
  };
}

function allocation(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  const strategy = pick(r, ['first', 'best', 'worst', 'next'] as const);
  const holes = Array.from({ length: 5 }, () => nextInt(r, 5, 60) * 10);
  const procs = Array.from(
    { length: 4 },
    () => nextInt(r, 8, 45) * 10 + nextInt(r, 0, 9),
  );
  const res = fitIntoPartitions(holes, procs, strategy);
  const show = (x: (typeof res)[number]) =>
    x.partition === null ? 'NONE' : `H${x.partition + 1}`;
  const left = res.reduce(
    (a, x) => a - (x.partition === null ? 0 : x.size),
    holes.reduce((a, b) => a + b, 0),
  );
  const order = res.map(show);
  const alt = (['first', 'best', 'worst', 'next'] as FitStrategy[])
    .filter((s) => s !== strategy)
    .map(
      (s) => [s, fitIntoPartitions(holes, procs, s).map(show).join()] as const,
    );
  return {
    title: FIT_NAMES[strategy],
    statement: [
      `Memory has five holes, in address order: ${holes.map((h, i) => `H${i + 1} = ${h} KB`).join(', ')}.`,
      `Processes of ${procs.join(', ')} KB arrive in that order. Place them with ${FIT_NAMES[strategy]}. The unused part of a hole stays available as a smaller hole.${strategy === 'next' ? ' Each search starts in the hole used last.' : ''}`,
    ],
    tables: [],
    fields: [
      {
        key: 'place',
        label: 'Hole for each process, or NONE',
        placeholder: 'e.g. H2 H5 NONE H1',
      },
      {
        key: 'free',
        label: 'Total free memory afterwards (KB)',
        placeholder: 'e.g. 412',
      },
    ],
    answers: { place: order.join(' '), free: String(left) },
    check: (k, v) => {
      if (k === 'free') return checkNumber(v, left);
      const got = parseSequence(v);
      if (got.join() === order.join()) return { ok: true };
      const match = alt.find(([, s]) => s === got.join());
      return match
        ? { ok: false, feedback: `That is ${FIT_NAMES[match[0]]}.` }
        : checkSequence(v, order);
    },
    hints: [
      'Keep a list of hole sizes and update it after every placement.',
      {
        first: 'First Fit scans from H1 every time.',
        best: 'Best Fit wants the smallest hole that still fits.',
        worst: 'Worst Fit always takes the largest hole.',
        next: 'Next Fit starts where the previous placement happened.',
      }[strategy],
      `The first process goes to ${order[0]}.`,
    ],
    solution: res.map(
      (x, i) =>
        (x.partition === null
          ? `${x.size} KB: no hole is large enough`
          : `${x.size} KB → H${x.partition + 1}, leaving ${x.left} KB there`) +
        (i === res.length - 1 ? `. Total free: ${left} KB` : ''),
    ),
    mistakes: [
      'Using the original hole size again after part of it was allocated.',
      'Restarting Next Fit from the first hole.',
    ],
  };
}

function translation(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  const pageSize = pick(r, [256, 512, 1024, 2048, 4096]);
  const table = shuffle(r, [1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 5);
  const page = nextInt(r, 0, 4);
  const addr = page * pageSize + nextInt(r, 1, pageSize - 1);
  const t = translate(addr, pageSize, table);
  const bits = Math.log2(pageSize);
  return {
    title: `Paging with ${pageSize}-byte pages`,
    statement: [
      `A system uses pages of ${pageSize} bytes. A process references virtual address ${addr}. Its page table is below; all pages are resident.`,
    ],
    tables: [
      {
        caption: 'Page table',
        head: ['Page', 'Frame'],
        rows: table.map((f, i) => [i, f]),
      },
    ],
    fields: [
      { key: 'page', label: 'Page number', placeholder: 'e.g. 2' },
      { key: 'offset', label: 'Offset', placeholder: 'e.g. 452' },
      { key: 'phys', label: 'Physical address', placeholder: 'e.g. 5572' },
      {
        key: 'bits',
        label: 'Bits needed for the offset',
        placeholder: 'e.g. 10',
      },
    ],
    answers: {
      page: String(t.page),
      offset: String(t.offset),
      phys: String(t.physical),
      bits: String(bits),
    },
    check: (k, v) =>
      checkNumber(
        v,
        { page: t.page, offset: t.offset, phys: t.physical!, bits }[k]!,
        k === 'phys'
          ? [
              [t.frame! * pageSize, 'Add the offset.'],
              [
                t.frame! + t.offset,
                'Multiply the frame number by the page size before adding the offset.',
              ],
              [addr, 'That is still the virtual address.'],
            ]
          : k === 'page'
            ? [
                [t.page + 1, 'Pages are numbered from 0.'],
                [t.frame!, 'That is the frame number.'],
              ]
            : [],
      ),
    hints: [
      'page = ⌊address / page size⌋ and offset = address mod page size.',
      'Look the page up in the table to get the frame.',
      'physical = frame × page size + offset.',
      `The page number is ${t.page}.`,
    ],
    solution: [`${t.explanation}.`, `log₂(${pageSize}) = ${bits} offset bits.`],
    mistakes: [
      'Numbering pages from 1.',
      'Adding the frame number instead of the frame’s base address.',
    ],
  };
}

function tlb(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  const t = nextInt(r, 1, 4) * 5;
  const m = nextInt(r, 6, 20) * 10;
  const h = pick(r, [0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.98]);
  const levels = pick(r, [1, 1, 2]);
  const eat = effectiveAccessTime(h, t, m, levels);
  const miss = t + (levels + 1) * m;
  const slow = (100 * (eat - m)) / m;
  return {
    title: `Effective access time, ${levels === 1 ? 'single-level' : 'two-level'} page table`,
    statement: [
      `A TLB lookup takes ${t} ns and a memory access ${m} ns. The TLB hit ratio is ${h * 100}%. The page table has ${levels === 1 ? 'one level' : 'two levels'} and is kept in memory. The TLB is searched first and there are no page faults.`,
    ],
    tables: [],
    fields: [
      {
        key: 'eat',
        label: 'Effective access time (ns)',
        placeholder: 'e.g. 140',
      },
      {
        key: 'slow',
        label: 'Slowdown compared with one bare memory access (%)',
        placeholder: 'e.g. 40',
      },
    ],
    answers: { eat: fmt(eat), slow: fmt(slow) },
    check: (k, v) =>
      k === 'eat'
        ? checkNumber(v, eat, [
            [
              h * (t + m) + (1 - h) * (t + levels * m),
              'After a miss you still have to access the data itself, in addition to the page table.',
            ],
            [
              h * (t + m) + (1 - h) * (levels + 1) * m,
              'The TLB lookup time is also paid on a miss.',
            ],
            [
              h * m + (1 - h) * (levels + 1) * m,
              'Include the TLB lookup time.',
            ],
          ])
        : checkNumber(v, slow),
    hints: [
      `On a hit: TLB lookup + one memory access = ${t + m} ns.`,
      `On a miss: TLB lookup + ${levels} page table access${levels > 1 ? 'es' : ''} + one data access.`,
      `The miss costs ${miss} ns.`,
      'EAT = h × hit cost + (1 − h) × miss cost.',
    ],
    solution: [
      `Hit: ${t} + ${m} = ${t + m} ns`,
      `Miss: ${t} + ${levels + 1} × ${m} = ${miss} ns`,
      `EAT = ${h} × ${t + m} + ${fmt(1 - h)} × ${miss} = ${fmt(eat)} ns`,
      `Slowdown = (${fmt(eat)} − ${m}) / ${m} = ${fmt(slow)}%`,
    ],
    mistakes: [
      'Forgetting the data access after a page table walk.',
      'Using the single-level formula for a two-level table.',
    ],
  };
}

function bankerState(r: RngState): BankerState {
  for (;;) {
    const n = nextInt(r, 4, 5);
    const allocation = Array.from({ length: n }, () =>
      Array.from({ length: 3 }, () => nextInt(r, 0, 3)),
    );
    const max = allocation.map((a) => a.map((x) => x + nextInt(r, 0, 4)));
    const available = Array.from({ length: 3 }, () => nextInt(r, 1, 3));
    const s = { available, allocation, max };
    try {
      const x = checkSafety(s);
      // prefer safe states that aren't trivial, keep a few unsafe ones
      if (x.safe ? x.steps[0].eligible.length < n : nextInt(r, 0, 9) === 0)
        return s;
    } catch {
      // max exceeded the totals, try again
    }
  }
}

function banker(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  const s = bankerState(r);
  const res = checkSafety(s);
  const need = computeNeed(s);
  const P = (i: number) => `P${i}`;
  const example = res.safe ? res.sequence.map(P).join(' ') : 'NONE';
  const v3 = (x: number[]) => x.join(' ');
  const p = nextInt(r, 0, need.length - 1);
  return {
    title: 'Safe state and safe sequence',
    statement: [
      `Consider ${need.length} processes and three resource types A, B, C with Available = (${s.available.join(', ')}).`,
      'Is the system in a safe state? If so, give any safe sequence; otherwise answer NONE.',
    ],
    tables: [
      {
        caption: 'Current state',
        head: ['Process', 'Allocation A B C', 'Max A B C'],
        rows: s.allocation.map((a, i) => [P(i), v3(a), v3(s.max[i])]),
      },
    ],
    fields: [
      {
        key: 'need',
        label: `Need of ${P(p)} (A B C)`,
        placeholder: 'e.g. 1 2 2',
      },
      { key: 'safe', label: 'Safe? (yes or no)', placeholder: 'yes / no' },
      {
        key: 'seq',
        label: 'A safe sequence, or NONE',
        placeholder: 'e.g. P1 P3 P0 P2 P4',
      },
    ],
    answers: { need: v3(need[p]), safe: res.safe ? 'yes' : 'no', seq: example },
    check: (k, input) => {
      if (k === 'need') {
        const got = parseSequence(input).join(' ');
        return got === v3(need[p])
          ? { ok: true }
          : {
              ok: false,
              feedback:
                got === v3(s.max[p])
                  ? 'That is Max. Subtract the allocation.'
                  : 'Need = Max − Allocation, entry by entry.',
            };
      }
      if (k === 'safe')
        return {
          ok:
            /^y/i.test(input.trim()) === res.safe &&
            /^[yn]/i.test(input.trim()),
        };
      const seq = parseSequence(input);
      if (seq.join() === 'NONE')
        return res.safe
          ? { ok: false, feedback: 'A safe sequence exists.' }
          : { ok: true };
      const c = validateSequence(
        s,
        seq.map((x) => Number(x.replace(/^P/, ''))),
      );
      return c.valid ? { ok: true } : { ok: false, feedback: c.reason };
    },
    hints: [
      'Compute Need = Max − Allocation for every process.',
      'Work starts equal to Available. Find any process whose whole Need row fits in Work.',
      'When a process finishes, add its Allocation (not its Max) to Work.',
      res.safe
        ? `${P(res.sequence[0])} can go first.`
        : 'At some point nobody fits any more.',
    ],
    solution: [
      ...need.map((n, i) => `Need ${P(i)} = (${n.join(', ')})`),
      ...res.steps.map(
        (x) =>
          `Work (${x.workBefore.join(', ')}) ≥ Need of ${P(x.process)}: it finishes, Work = (${x.workAfter.join(', ')})`,
      ),
      res.safe
        ? `Safe. One sequence is ${example}. Any other valid order is accepted too.`
        : `Unsafe: ${res.stuck.map(P).join(', ')} cannot be guaranteed to finish. That is not yet a deadlock.`,
    ],
    mistakes: [
      'Adding Max or Need back to Work instead of Allocation.',
      'Believing there is only one safe sequence.',
      'Calling an unsafe state a deadlock.',
    ],
  };
}

function detection(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  let d: DetectionInput;
  let res: ReturnType<typeof detectDeadlock>;
  const want = nextInt(r, 0, 1);
  do {
    const n = 4;
    d = {
      available: [nextInt(r, 0, 1), nextInt(r, 0, 1), nextInt(r, 0, 1)],
      allocation: Array.from({ length: n }, () =>
        [0, 1, 2].map(() => nextInt(r, 0, 2)),
      ),
      request: Array.from({ length: n }, () =>
        [0, 1, 2].map(() => nextInt(r, 0, 2)),
      ),
    };
    res = detectDeadlock(d);
  } while (
    res.deadlocked.length > 0 !== Boolean(want) ||
    res.steps.length === 0
  );
  const ans = res.deadlocked.length
    ? res.deadlocked.map((p) => `P${p}`).join(' ')
    : 'NONE';
  return {
    title: 'Multiple-instance detection',
    statement: [
      `Resource types A, B, C have several instances each. Available = (${d.available.join(', ')}). Which processes are deadlocked?`,
    ],
    tables: [
      {
        caption: 'Allocation and outstanding requests',
        head: ['Process', 'Allocation A B C', 'Request A B C'],
        rows: d.allocation.map((a, i) => [
          `P${i}`,
          a.join(' '),
          d.request[i].join(' '),
        ]),
      },
    ],
    fields: [
      {
        key: 'dead',
        label: 'Deadlocked processes, or NONE',
        placeholder: 'e.g. P1 P3',
      },
    ],
    answers: { dead: ans },
    check: (_k, v) => {
      const ok =
        parseSequence(v).sort().join() === parseSequence(ans).sort().join();
      return ok
        ? { ok }
        : {
            ok,
            feedback: res.deadlocked.length
              ? undefined
              : 'Look again for a process whose request can be met right now.',
          };
    },
    hints: [
      'Work = Available. A process that holds nothing is finished from the start.',
      'Assume optimistically that a process whose request can be met will finish and return everything.',
      res.steps.length ? `P${res.steps[0].process} is not deadlocked.` : '',
    ].filter(Boolean),
    solution: [
      ...res.steps.map(
        (s) => `P${s.process} ${s.reason}. Work = (${s.workAfter.join(', ')})`,
      ),
      res.deadlocked.length
        ? `No remaining request fits, so ${ans} are deadlocked.`
        : 'Everyone can finish: no deadlock.',
    ],
    mistakes: [
      'Using Max − Allocation: detection looks at current requests, not possible future ones.',
      'Concluding deadlock from a cycle although there are several instances.',
    ],
  };
}

function disk(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  const algorithm = pick(r, [
    'fcfs',
    'sstf',
    'scan',
    'cscan',
    'look',
    'clook',
  ] as const);
  const cylinders: number[] = [];
  while (cylinders.length < 7) {
    const c = nextInt(r, 2, 197);
    if (!cylinders.includes(c)) cylinders.push(c);
  }
  let head = nextInt(r, 40, 160);
  while (cylinders.includes(head)) head++;
  const direction = pick(r, [1, -1] as const);
  const run = (a: DiskAlgorithmId) =>
    simulateDisk(a, {
      requests: cylinders.map((cylinder) => ({ cylinder })),
      head,
      direction,
      min: 0,
      max: 199,
    });
  const res = run(algorithm);
  const pair: Partial<Record<DiskAlgorithmId, DiskAlgorithmId>> = {
    scan: 'look',
    look: 'scan',
    cscan: 'clook',
    clook: 'cscan',
    sstf: 'fcfs',
  };
  const other = pair[algorithm];
  const directional = !['fcfs', 'sstf'].includes(algorithm);
  const order = res.order.map(String);
  return {
    title: DISK_NAMES[algorithm],
    statement: [
      `A disk has cylinders 0–199. The head is at cylinder ${head}${directional ? ` and moving towards ${direction === 1 ? 'higher' : 'lower'} cylinders` : ''}. Requests, in arrival order: ${cylinders.join(', ')}.`,
      algorithm === 'cscan'
        ? 'The head goes to the end of the disk, and the return sweep counts as movement.'
        : algorithm === 'scan'
          ? 'The head travels to the end of the disk before it reverses.'
          : algorithm === 'clook'
            ? 'The jump back to the furthest request counts as movement.'
            : 'Count the total head movement.',
    ],
    tables: [],
    fields: [
      {
        key: 'total',
        label: 'Total head movement (cylinders)',
        placeholder: 'e.g. 236',
      },
      { key: 'order', label: 'Service order', placeholder: 'e.g. 65 67 37 …' },
    ],
    answers: { total: String(res.totalMovement), order: order.join(' ') },
    check: (k, v) =>
      k === 'total'
        ? checkNumber(
            v,
            res.totalMovement,
            other
              ? [
                  [
                    run(other).totalMovement,
                    `That is ${DISK_NAMES[other]}. ${['scan', 'cscan'].includes(algorithm) ? 'This algorithm goes all the way to the end.' : ['look', 'clook'].includes(algorithm) ? 'This algorithm turns at the last request, not at the end of the disk.' : ''}`,
                  ],
                ]
              : [],
          )
        : checkSequence(v, order),
    hints: [
      'Sort the requests and mark the head position among them.',
      directional
        ? 'Serve everything ahead in the current direction first.'
        : algorithm === 'sstf'
          ? 'From each position, go to the nearest remaining request.'
          : 'Serve strictly in arrival order.',
      `The first request served is ${order[0]}.`,
      `The head visits ${res.track.join(' → ')}.`,
    ],
    solution: [
      `Head path: ${res.track.join(' → ')}`,
      `Distances: ${res.track
        .slice(1)
        .map((c, i) => Math.abs(c - res.track[i]))
        .join(' + ')} = ${res.totalMovement}`,
      `Average per request: ${fmt(res.averageMovement)} cylinders`,
    ],
    mistakes: [
      'Stopping SCAN at the last request (that is LOOK).',
      'Ignoring the return sweep of the circular algorithms.',
    ],
    visual: { type: 'disk', algorithm, cylinders, head, direction, max: 199 },
  };
}

function semaphore(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  const initial = nextInt(r, 0, 3);
  const s = createSemaphore('S', initial);
  const ops: string[] = [];
  const trace: string[] = [];
  let id = 0;
  let waits = 0;
  let signals = 0;
  for (let i = 0; i < nextInt(r, 8, 11); i++) {
    // at most one more signal than waits so far
    if (nextInt(r, 0, 9) < 6) {
      ops.push('P');
      waits++;
      semWait(s, ++id);
    } else {
      ops.push('V');
      signals++;
      semSignal(s);
    }
    trace.push(`${ops[i]}(S): value ${s.value}, ${s.waiters.length} blocked`);
  }
  const signed = initial - waits + signals;
  return {
    title: 'Tracing a counting semaphore',
    statement: [
      `A counting semaphore S starts at ${initial}. Different processes perform these operations in order: ${ops.join(', ')}.`,
      'P is wait and V is signal. The value never goes below zero; a process that finds it at zero is put in a queue.',
    ],
    tables: [],
    fields: [
      { key: 'value', label: 'Final value of S', placeholder: 'e.g. 1' },
      {
        key: 'blocked',
        label: 'Processes still blocked',
        placeholder: 'e.g. 2',
      },
      {
        key: 'signed',
        label: 'Final value if S were allowed to go negative',
        placeholder: 'e.g. -2',
      },
    ],
    answers: {
      value: String(s.value),
      blocked: String(s.waiters.length),
      signed: String(signed),
    },
    check: (k, v) =>
      checkNumber(
        v,
        { value: s.value, blocked: s.waiters.length, signed }[k]!,
        k === 'value' && signed < 0
          ? [
              [
                signed,
                'That is the value in the convention that allows negative numbers. Here it stops at 0.',
              ],
            ]
          : [],
      ),
    hints: [
      'Keep two numbers: the value and the length of the queue.',
      'A V with somebody waiting wakes them and leaves the value at 0.',
      `There are ${waits} P operations and ${signals} V operations.`,
    ],
    solution: [
      ...trace,
      `Negative convention: ${initial} − ${waits} + ${signals} = ${signed}; when negative, its magnitude is the number blocked.`,
    ],
    mistakes: [
      'Incrementing the value even though a waiter was woken.',
      'Mixing the two textbook conventions.',
    ],
  };
}

function fork(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  const n = nextInt(r, 2, 4);
  const before = nextInt(r, 0, 1) === 1;
  // run it on the kernel instead of trusting the formula
  const print: Instr = {
    op: 'SEND',
    channel: 'stdout',
    data: 'x',
    nonblocking: true,
  };
  const k = new Kernel();
  k.dispatch({ type: 'channel', name: 'stdout', capacity: 1000 });
  k.dispatch({
    type: 'spawn',
    spec: {
      name: 'main',
      program: [
        ...(before ? [print] : []),
        ...Array.from({ length: n }, (): Instr => ({ op: 'FORK' })),
        print,
      ],
    },
  });
  k.run();
  const total = k.s.counters.created;
  const prints = k.s.counters.messages;
  const code = [
    'int main() {',
    ...(before ? ['  write(1, "x", 1);'] : []),
    ...Array.from({ length: n }, () => '  fork();'),
    '  write(1, "x", 1);',
    '}',
  ].join('\n');
  return {
    title: 'Counting processes after fork()',
    statement: [
      'How many processes does this program create, and how often is "x" written? Assume every fork succeeds.',
      code,
    ],
    tables: [],
    fields: [
      {
        key: 'total',
        label: 'Total processes, including the original',
        placeholder: 'e.g. 8',
      },
      { key: 'child', label: 'Child processes created', placeholder: 'e.g. 7' },
      {
        key: 'prints',
        label: 'Number of x characters written',
        placeholder: 'e.g. 8',
      },
    ],
    answers: {
      total: String(total),
      child: String(total - 1),
      prints: String(prints),
    },
    check: (key, v) =>
      checkNumber(
        v,
        { total, child: total - 1, prints }[key]!,
        key === 'total'
          ? [
              [
                n + 1,
                'Children also execute the forks that follow, so the count doubles each time.',
              ],
              [total - 1, 'Include the original process.'],
            ]
          : key === 'child'
            ? [[total, 'Do not count the original process.']]
            : [[total, 'Do not forget the write before the first fork.']],
      ),
    hints: [
      'After a fork, parent and child both continue with the next line.',
      'Draw the process tree one fork at a time.',
      `${n} forks in a row double the count ${n} times.`,
    ],
    solution: [
      `Each fork doubles the number of processes: 2^${n} = ${total}.`,
      `Children = ${total} − 1 = ${total - 1}.`,
      `The last write runs in all ${total} processes${before ? ', and the first one ran once, before any fork' : ''}: ${prints}.`,
      'The simulated kernel ran this program and counted the same numbers.',
    ],
    mistakes: [
      'Assuming only the parent forks again.',
      'Forgetting to include or exclude the original process.',
    ],
  };
}

function files(r: RngState): Omit<ExamProblem, 'topic' | 'seed'> {
  const strategy = pick(r, ['contiguous', 'linked', 'indexed'] as const);
  const blockSize = pick(r, [512, 1024, 2048, 4096]);
  const blocks = nextInt(r, 5, 12);
  const size = blocks * blockSize - nextInt(r, 1, blockSize - 1);
  const byte = nextInt(r, 0, size - 1);
  const logical = Math.floor(byte / blockSize);
  const plan = planAllocation(
    Array.from({ length: 64 }, () => false),
    blocks,
    strategy,
  );
  if (!plan.ok) throw new Error('unreachable');
  const reads = directAccessBlocks(plan.extent, logical, strategy).length;
  const waste = blocks * blockSize - size;
  const slow = {
    contiguous: 'start block + logical block: one read',
    linked: `follow the chain from the first block: ${logical} + 1 = ${logical + 1} reads`,
    indexed: 'read the index block, then the data block: two reads',
  }[strategy];
  return {
    title: `${strategy[0].toUpperCase()}${strategy.slice(1)} allocation`,
    statement: [
      `A file of ${size} bytes is stored with ${strategy} allocation in blocks of ${blockSize} bytes. Only its directory entry is in memory${strategy === 'linked' ? ', and pointers take negligible space' : strategy === 'indexed' ? '; the index fits in one block' : ''}.`,
      `A program reads the single byte at position ${byte} (counting from 0).`,
    ],
    tables: [],
    fields: [
      { key: 'blocks', label: 'Data blocks occupied', placeholder: 'e.g. 9' },
      {
        key: 'logical',
        label: 'Logical block of the byte (from 0)',
        placeholder: 'e.g. 4',
      },
      { key: 'reads', label: 'Disk block reads needed', placeholder: 'e.g. 5' },
      {
        key: 'waste',
        label: 'Internal fragmentation (bytes)',
        placeholder: 'e.g. 112',
      },
    ],
    answers: {
      blocks: String(blocks),
      logical: String(logical),
      reads: String(reads),
      waste: String(waste),
    },
    check: (k, v) =>
      checkNumber(
        v,
        { blocks, logical, reads, waste }[k]!,
        k === 'blocks'
          ? [
              [
                blocks - 1,
                'Round up: a partly filled block is still a whole block.',
              ],
              [blocks + 1, 'Count only data blocks here.'],
            ]
          : k === 'reads' && strategy === 'linked'
            ? [[logical, 'The target block itself has to be read as well.']]
            : k === 'reads' && strategy === 'indexed'
              ? [[1, 'The index block must be read first.']]
              : k === 'logical'
                ? [[logical + 1, 'Blocks are numbered from 0.']]
                : [],
      ),
    hints: [
      'blocks = ⌈size / block size⌉.',
      'logical block = ⌊position / block size⌋.',
      slow,
    ],
    solution: [
      `⌈${size} / ${blockSize}⌉ = ${blocks} blocks`,
      `⌊${byte} / ${blockSize}⌋ = ${logical}`,
      `Reads: ${slow}`,
      `Waste: ${blocks} × ${blockSize} − ${size} = ${plural(waste, 'byte')}`,
    ],
    mistakes: [
      'Expecting fast random access from linked allocation.',
      'Forgetting the index block.',
    ],
  };
}

const GENERATORS: Record<
  TopicId,
  (r: RngState) => Omit<ExamProblem, 'topic' | 'seed'>
> = {
  cpu,
  pages,
  allocation,
  translation,
  tlb,
  banker,
  detection,
  disk,
  semaphore,
  fork,
  files,
};

export function generateProblem(topic: TopicId, seed: number): ExamProblem {
  return { topic, seed, ...GENERATORS[topic](createRng(seed * 2654435761)) };
}
