import type {
  DiskAlgorithmId,
  ReplacementId,
  SchedulerId,
} from '../../kernel/core/SystemConfig';
import {
  checkSafety,
  validateSequence,
  requestResources,
  type BankerState,
} from '../../kernel/deadlock/BankersAlgorithm';
import { detectDeadlock } from '../../kernel/deadlock/Detection';
import { DISK_NAMES, simulateDisk } from '../../kernel/io/DiskScheduler';
import {
  FIT_NAMES,
  allocate,
  compact,
  createContiguous,
  memoryStats,
  release,
  runFit,
  type FitStrategy,
  type MemoryOp,
} from '../../kernel/memory/ContiguousAllocation';
import {
  parseReferenceString,
  simulateReplacement,
} from '../../kernel/memory/PageReplacement';
import { runCpuLab, type JobSpec } from '../../kernel/scheduling/CpuLab';
import { POLICIES } from '../../kernel/scheduling';
import { explore } from '../../kernel/synchronization/ConcurrencyVM';
import {
  diningProblem,
  raceProblem,
  type DiningStrategy,
} from '../../kernel/synchronization/Problems';

export type Control =
  | {
      key: string;
      label: string;
      type: 'select';
      options: { value: string; label: string }[];
      initial: string;
    }
  | {
      key: string;
      label: string;
      type: 'int';
      min: number;
      max: number;
      initial: number;
    }
  | {
      key: string;
      label: string;
      type: 'text';
      placeholder: string;
      initial: string;
    };

export type Values = Record<string, string | number>;

export interface Outcome {
  passed: boolean;
  metrics: { label: string; value: string; target: string; ok: boolean }[];
  note?: string;
}

export interface Challenge {
  id: string;
  title: string;
  area: 'CPU' | 'Memory' | 'Concurrency' | 'Deadlock' | 'Disk';
  difficulty: 1 | 2 | 3;
  scenario: string;
  given?: { head: string[]; rows: (string | number)[][] };
  objective: string;
  constraints: string[];
  controls: Control[];
  evaluate: (v: Values) => Outcome;
  hints: string[];
  explanation: string;
  // the tests use this to check that it's solvable
  solution: Values;
}

const SCHED = (ids: SchedulerId[]) =>
  ids.map((value) => ({ value, label: POLICIES[value].name }));
const jobTable = (jobs: JobSpec[], extra = false) => ({
  head: [
    'Process',
    'Arrival',
    'Bursts (CPU, I/O, …)',
    ...(extra ? ['Priority'] : []),
  ],
  rows: jobs.map((j) => [
    j.name,
    j.arrival,
    j.bursts.join(', '),
    ...(extra ? [j.priority ?? 0] : []),
  ]),
});
const m = (
  label: string,
  value: number,
  op: '≤' | '≥' | '=',
  target: number,
  digits = 2,
) => ({
  label,
  value: Number.isInteger(value) ? String(value) : value.toFixed(digits),
  target: `${op} ${target}`,
  ok:
    op === '≤'
      ? value <= target + 1e-9
      : op === '≥'
        ? value >= target - 1e-9
        : Math.abs(value - target) < 1e-9,
});
const outcome = (metrics: Outcome['metrics'], note?: string): Outcome => ({
  passed: metrics.every((x) => x.ok),
  metrics,
  note,
});

const convoy: JobSpec[] = [
  { name: 'render', arrival: 0, bursts: [30] },
  { name: 'click', arrival: 1, bursts: [2] },
  { name: 'type', arrival: 2, bursts: [3] },
  { name: 'save', arrival: 3, bursts: [4] },
];
const interactive: JobSpec[] = [
  { name: 'A', arrival: 0, bursts: [12] },
  { name: 'B', arrival: 0, bursts: [10] },
  { name: 'C', arrival: 1, bursts: [8] },
  { name: 'D', arrival: 2, bursts: [6] },
];
const mixed: JobSpec[] = [
  { name: 'P1', arrival: 0, bursts: [7] },
  { name: 'P2', arrival: 0, bursts: [4] },
  { name: 'P3', arrival: 1, bursts: [9] },
  { name: 'P4', arrival: 3, bursts: [3] },
];
const starving: JobSpec[] = [
  { name: 'report', arrival: 0, bursts: [6], priority: 9 },
  ...Array.from({ length: 12 }, (_, i) => ({
    name: `job${i + 1}`,
    arrival: i * 4,
    bursts: [4],
    priority: 1,
  })),
];

const BANK: BankerState = {
  available: [2, 1, 1],
  allocation: [
    [1, 0, 1],
    [2, 1, 0],
    [0, 1, 2],
    [1, 1, 0],
  ],
  max: [
    [3, 2, 2],
    [4, 2, 1],
    [2, 2, 4],
    [1, 1, 1],
  ],
};
const LOCKED = {
  available: [0, 0, 1],
  allocation: [
    [1, 0, 2],
    [2, 0, 2],
    [0, 2, 0],
    [1, 0, 2],
  ],
  request: [
    [0, 1, 0],
    [2, 2, 1],
    [2, 1, 1],
    [0, 1, 0],
  ],
};
const FRAG_OPS: MemoryOp[] = [
  { type: 'alloc', id: 'A', size: 280 },
  { type: 'alloc', id: 'B', size: 250 },
  { type: 'alloc', id: 'C', size: 160 },
  { type: 'alloc', id: 'D', size: 120 },
  { type: 'alloc', id: 'E', size: 50 },
  { type: 'free', id: 'A' },
  { type: 'free', id: 'C' },
  { type: 'free', id: 'E' },
  { type: 'alloc', id: 'F', size: 150 },
  { type: 'alloc', id: 'G', size: 160 },
  { type: 'alloc', id: 'H', size: 240 },
];
const WS = '1 2 1 5 2 4 3 2 5 1 4 2 1 4 3 2';

export const CHALLENGES: Challenge[] = [
  {
    id: 'convoy',
    title: 'Break the convoy',
    area: 'CPU',
    difficulty: 1,
    scenario:
      'A long render job arrived one millisecond before three quick interactions. Under FCFS everybody queues behind it.',
    given: jobTable(convoy),
    objective: 'Bring the average waiting time to 3.5 ms or less.',
    constraints: ['No context switch cost', 'Pick any policy and quantum'],
    controls: [
      {
        key: 'scheduler',
        label: 'Policy',
        type: 'select',
        options: SCHED(['fcfs', 'sjf', 'srtf', 'rr', 'hrrn']),
        initial: 'fcfs',
      },
      {
        key: 'quantum',
        label: 'Quantum (Round Robin)',
        type: 'int',
        min: 1,
        max: 20,
        initial: 4,
      },
    ],
    evaluate: (v) =>
      outcome([
        m(
          'Average waiting (ms)',
          runCpuLab(convoy, {
            scheduler: v.scheduler as SchedulerId,
            quantum: Number(v.quantum),
          }).system.avgWaiting!,
          '≤',
          3.5,
        ),
      ]),
    hints: [
      'The long job starts first whatever you do. Can it be interrupted?',
      'SJF is not enough: it never preempts.',
      'Which policy preempts as soon as something shorter arrives?',
    ],
    explanation:
      'SRTF preempts the render job on every short arrival. SJF would be optimal only if all jobs were present at the start. This is the convoy effect.',
    solution: { scheduler: 'srtf', quantum: 4 },
  },
  {
    id: 'responsive',
    title: 'Snappy but not frantic',
    area: 'CPU',
    difficulty: 2,
    scenario:
      'Four CPU-bound jobs share a machine on which each context switch costs 1 ms.',
    given: jobTable(interactive),
    objective:
      'Average response time of at most 7 ms with at most 10 context switches.',
    constraints: ['Round Robin only', 'Context switch cost 1 ms'],
    controls: [
      {
        key: 'quantum',
        label: 'Quantum (ms)',
        type: 'int',
        min: 1,
        max: 15,
        initial: 1,
      },
    ],
    evaluate: (v) => {
      const s = runCpuLab(interactive, {
        scheduler: 'rr',
        quantum: Number(v.quantum),
        contextSwitchCost: 1,
      }).system;
      return outcome(
        [
          m('Average response (ms)', s.avgResponse!, '≤', 7),
          m('Context switches', s.contextSwitches, '≤', 10),
        ],
        `CPU overhead ${(s.overhead * 100).toFixed(1)}%`,
      );
    },
    hints: [
      'A tiny quantum answers quickly but switches constantly.',
      'A huge quantum degenerates into FCFS.',
      'Look between 3 and 5.',
    ],
    explanation:
      'Response time grows roughly with (n − 1) × (quantum + switch cost), while the number of switches falls as total work / quantum. The answer lies where both limits hold.',
    solution: { quantum: 4 },
  },
  {
    id: 'best-quantum',
    title: 'Find the best quantum',
    area: 'CPU',
    difficulty: 2,
    scenario:
      'For this workload, average turnaround time does not improve steadily as the quantum grows.',
    given: jobTable(mixed),
    objective:
      'Choose a quantum that gives the lowest average turnaround time of all quanta from 1 to 12.',
    constraints: ['Round Robin', 'No context switch cost'],
    controls: [
      {
        key: 'quantum',
        label: 'Quantum (ms)',
        type: 'int',
        min: 1,
        max: 12,
        initial: 2,
      },
    ],
    evaluate: (v) => {
      const tat = (q: number) =>
        runCpuLab(mixed, { scheduler: 'rr', quantum: q }).system.avgTurnaround!;
      const best = Math.min(
        ...Array.from({ length: 12 }, (_, i) => tat(i + 1)),
      );
      return outcome([
        m('Average turnaround (ms)', tat(Number(v.quantum)), '≤', best),
      ]);
    },
    hints: [
      'Try a few values and write the results down.',
      'A quantum just long enough to finish some bursts in one go helps.',
      '4 is a local optimum. Is it the global one? Compare it with a quantum that covers the longest burst.',
    ],
    explanation:
      'Turnaround improves when most bursts finish within one quantum. Here it dips at 4, gets worse at 6 and reaches its best from 9 on, when nothing is preempted at all. That optimum is really FCFS: turnaround alone says nothing about response time.',
    solution: { quantum: 9 },
  },
  {
    id: 'starvation',
    title: 'Rescue the report',
    area: 'CPU',
    difficulty: 2,
    scenario:
      'A low-priority report (priority 9; lower is more important) shares the CPU with an endless stream of priority-1 jobs.',
    given: jobTable(starving.slice(0, 4), true),
    objective:
      'The report must wait at most 36 ms, while the average wait of the other jobs stays at or below 2.5 ms.',
    constraints: [
      'Preemptive priority scheduling, with or without aging',
      'Twelve priority-1 jobs in total, one every 4 ms',
    ],
    controls: [
      {
        key: 'scheduler',
        label: 'Policy',
        type: 'select',
        options: SCHED(['priority-preemptive', 'priority-aging']),
        initial: 'priority-preemptive',
      },
      {
        key: 'aging',
        label: 'Aging interval (ms)',
        type: 'int',
        min: 1,
        max: 50,
        initial: 20,
      },
    ],
    evaluate: (v) => {
      const r = runCpuLab(starving, {
        scheduler: v.scheduler as SchedulerId,
        agingInterval: Number(v.aging),
      });
      const others = r.processes.slice(1);
      return outcome([
        m('Report waits (ms)', r.processes[0].waiting, '≤', 36),
        m(
          'Others wait on average (ms)',
          others.reduce((a, p) => a + p.waiting, 0) / others.length,
          '≤',
          2.5,
        ),
      ]);
    },
    hints: [
      'Without aging the report runs only after every priority-1 job.',
      'It must climb 8 levels just to draw level with the others.',
      'An interval of 1 ms reaches that quickly but lets waiting jobs overtake each other too. Try the next value.',
    ],
    explanation:
      'Aging raises the priority of a waiting process by one step per interval, so its waiting time has a bound. Too short an interval erases the priorities altogether.',
    solution: { scheduler: 'priority-aging', aging: 2 },
  },
  {
    id: 'page-budget',
    title: 'Page fault budget',
    area: 'Memory',
    difficulty: 1,
    scenario: `A process keeps coming back to pages 1 and 2 and visits three others now and then. Reference string: ${WS}.`,
    objective: 'At most 8 page faults with only 3 frames.',
    constraints: ['3 frames', 'Online policies only: no Optimal'],
    controls: [
      {
        key: 'policy',
        label: 'Replacement policy',
        type: 'select',
        options: [
          { value: 'fifo', label: 'FIFO' },
          { value: 'lru', label: 'LRU' },
          { value: 'clock', label: 'Clock' },
          { value: 'lfu', label: 'LFU' },
        ],
        initial: 'fifo',
      },
    ],
    evaluate: (v) =>
      outcome([
        m(
          'Page faults',
          simulateReplacement(
            parseReferenceString(WS),
            3,
            v.policy as ReplacementId,
          ).faults,
          '≤',
          8,
        ),
      ]),
    hints: [
      'Pages 1 and 2 are used often overall.',
      'Recency is not the same as popularity. Which policy counts?',
    ],
    explanation:
      'LFU keeps the popular pages 1 and 2 through the excursions: 8 faults, against 11 for FIFO, LRU and Clock. This is a property of this string, not a general win: LFU does badly when old popularity goes stale.',
    solution: { policy: 'lfu' },
  },
  {
    id: 'belady',
    title: 'Summon Belady',
    area: 'Memory',
    difficulty: 3,
    scenario:
      'Intuition says that more memory never hurts. Prove intuition wrong.',
    objective:
      'Enter a reference string that makes FIFO fault more often with 4 frames than with 3.',
    constraints: ['At most 20 references', 'FIFO replacement'],
    controls: [
      {
        key: 'refs',
        label: 'Reference string',
        type: 'text',
        placeholder: '1 2 3 …',
        initial: '1 2 3 4 1 2 3 4',
      },
    ],
    evaluate: (v) => {
      const refs = parseReferenceString(String(v.refs));
      const f = (n: number) => simulateReplacement(refs, n, 'fifo').faults;
      return outcome([
        m('References', refs.length, '≤', 20),
        {
          label: 'Faults with 4 frames',
          value: String(f(4)),
          target: `> ${f(3)} (3 frames)`,
          ok: f(4) > f(3),
        },
      ]);
    },
    hints: [
      'You need at least 5 different pages.',
      'Start with 1 2 3 4 1 2, then bring in page 5.',
      'Repeat the opening after the new page.',
    ],
    explanation:
      'FIFO is not a stack algorithm: the pages held with 3 frames need not be a subset of those held with 4. LRU and Optimal have that inclusion property, so they are immune.',
    solution: { refs: '1 2 3 4 1 2 5 1 2 3 4 5' },
  },
  {
    id: 'safe-sequence',
    title: 'Safe passage',
    area: 'Deadlock',
    difficulty: 2,
    scenario: `Four processes share three resource types. Available = (${BANK.available.join(', ')}).`,
    given: {
      head: ['Process', 'Allocation', 'Max'],
      rows: BANK.allocation.map((a, i) => [
        `P${i}`,
        a.join(' '),
        BANK.max[i].join(' '),
      ]),
    },
    objective: 'Give an order in which every process can finish.',
    constraints: ['Any valid order is accepted'],
    controls: [
      {
        key: 'seq',
        label: 'Sequence',
        type: 'text',
        placeholder: 'P0 P1 P2 P3',
        initial: '',
      },
    ],
    evaluate: (v) => {
      const seq = String(v.seq)
        .split(/[^0-9]+/)
        .filter(Boolean)
        .map(Number);
      const r = validateSequence(BANK, seq);
      return outcome(
        [
          {
            label: 'Sequence',
            value: r.valid ? 'safe' : 'not safe',
            target: 'safe',
            ok: r.valid,
          },
        ],
        r.valid ? undefined : r.reason,
      );
    },
    hints: [
      'Compute Need = Max − Allocation first.',
      'Which rows of Need fit into (2, 1, 1)?',
      'P3 needs only (0, 0, 1).',
    ],
    explanation:
      'Whoever finishes returns its allocation, which lets the next one through. If at least one complete order exists, the state is safe.',
    solution: {
      seq: checkSafety(BANK)
        .sequence.map((p) => `P${p}`)
        .join(' '),
    },
  },
  {
    id: 'banker-request',
    title: 'The banker says no',
    area: 'Deadlock',
    difficulty: 3,
    scenario:
      'Same state as Safe Passage. Every unit P0 asks for exists and is available, and yet the banker may refuse.',
    given: {
      head: ['Process', 'Allocation', 'Max'],
      rows: BANK.allocation.map((a, i) => [
        `P${i}`,
        a.join(' '),
        BANK.max[i].join(' '),
      ]),
    },
    objective:
      'Find a request that is within P0’s need and within Available, but would leave the system unsafe.',
    constraints: [`Available = (${BANK.available.join(', ')})`],
    controls: ['A', 'B', 'C'].map((c) => ({
      key: c,
      label: `Units of ${c}`,
      type: 'int' as const,
      min: 0,
      max: 3,
      initial: 0,
    })),
    evaluate: (v) => {
      const r = requestResources(BANK, 0, [
        Number(v.A),
        Number(v.B),
        Number(v.C),
      ]);
      return outcome(
        [
          {
            label: 'Verdict',
            value: r.kind,
            target: 'unsafe',
            ok: r.kind === 'unsafe',
          },
        ],
        r.message,
      );
    },
    hints: [
      'After the grant nobody’s remaining need may fit.',
      'P3 is everybody’s way out. What does it need?',
      'Take the last unit of C.',
    ],
    explanation:
      'Once the last unit of C is gone, no process is certain to finish. Unsafe does not mean deadlocked; it means the kernel can no longer guarantee that deadlock is avoidable.',
    solution: { A: 0, B: 0, C: 1 },
  },
  {
    id: 'recover',
    title: 'One must go',
    area: 'Deadlock',
    difficulty: 2,
    scenario: `Four processes are deadlocked. Available = (${LOCKED.available.join(', ')}).`,
    given: {
      head: ['Process', 'Holds', 'Requests'],
      rows: LOCKED.allocation.map((a, i) => [
        `P${i}`,
        a.join(' '),
        LOCKED.request[i].join(' '),
      ]),
    },
    objective:
      'Terminate exactly one process so that all the others can finish.',
    constraints: ['One victim'],
    controls: [
      {
        key: 'victim',
        label: 'Victim',
        type: 'select',
        options: [0, 1, 2, 3].map((i) => ({
          value: String(i),
          label: `P${i}`,
        })),
        initial: '0',
      },
    ],
    evaluate: (v) => {
      const p = Number(v.victim);
      const zero = (rows: number[][]) =>
        rows.map((r, i) => (i === p ? r.map(() => 0) : r));
      const left = detectDeadlock({
        available: LOCKED.available.map((x, j) => x + LOCKED.allocation[p][j]),
        allocation: zero(LOCKED.allocation),
        request: zero(LOCKED.request),
      }).deadlocked;
      return outcome(
        [m('Still deadlocked', left.length, '=', 0)],
        left.length
          ? `Still stuck: ${left.map((x) => `P${x}`).join(', ')}`
          : undefined,
      );
    },
    hints: [
      'What does everybody lack? Look at the columns of the request table.',
      'B is the bottleneck. Who holds most of it?',
    ],
    explanation:
      'Terminating a process returns its allocation. The right victim releases what starts a chain reaction, not the one that holds most: P2 owns the fewest units here, but all of B.',
    solution: { victim: '2' },
  },
  {
    id: 'philosophers',
    title: 'Dinner without disaster',
    area: 'Concurrency',
    difficulty: 1,
    scenario:
      'Three philosophers, three forks. If all pick up the left fork at once, nobody ever eats.',
    objective:
      'Choose a protocol that is free of deadlock in every possible interleaving.',
    constraints: [
      'Checked by exploring all interleavings, not by one lucky run',
    ],
    controls: [
      {
        key: 'strategy',
        label: 'Protocol',
        type: 'select',
        options: [
          { value: 'naive', label: 'Left fork, then right fork' },
          { value: 'ordered', label: 'Lower-numbered fork first' },
          { value: 'waiter', label: 'Ask a waiter' },
          { value: 'limited', label: 'At most n − 1 at the table' },
        ],
        initial: 'naive',
      },
    ],
    evaluate: (v) => {
      const e = explore(diningProblem(3, 1, v.strategy as DiningStrategy));
      return outcome([
        {
          label: 'Reachable deadlocks',
          value: e.deadlock ? 'yes' : 'none',
          target: 'none',
          ok: e.deadlock === null,
        },
        {
          label: 'States explored',
          value: String(e.states),
          target: 'all',
          ok: e.complete,
        },
      ]);
    },
    hints: [
      'Break one of the four Coffman conditions.',
      'Which three options remove circular wait or hold-and-wait?',
    ],
    explanation:
      'Ordering forks removes circular wait. The waiter makes taking both forks one step. Limiting diners guarantees that someone has two forks.',
    solution: { strategy: 'ordered' },
  },
  {
    id: 'race',
    title: 'Stop the race',
    area: 'Concurrency',
    difficulty: 1,
    scenario:
      'Two threads increment a shared counter twice each. The result should be 4 but often is not.',
    objective: 'Make 4 the only possible result.',
    constraints: ['Verified over all interleavings'],
    controls: [
      {
        key: 'protection',
        label: 'Protection',
        type: 'select',
        options: [
          { value: 'none', label: 'None' },
          { value: 'mutex', label: 'Mutex around read-add-write' },
          {
            value: 'semaphore',
            label: 'Binary semaphore around read-add-write',
          },
        ],
        initial: 'none',
      },
    ],
    evaluate: (v) => {
      const e = explore(raceProblem(v.protection as 'none', 2));
      return outcome([
        {
          label: 'Possible results',
          value: e.outcomes
            .map((o) => o.outcome.replace('counter = ', ''))
            .join(', '),
          target: '4',
          ok:
            e.outcomes.length === 1 && e.outcomes[0].outcome === 'counter = 4',
        },
      ]);
    },
    hints: [
      'counter++ is three steps, not one.',
      'All three steps must happen without interference.',
    ],
    explanation:
      'Mutual exclusion makes read-add-write atomic with respect to the other thread, so no update can be lost.',
    solution: { protection: 'mutex' },
  },
  {
    id: 'disk',
    title: 'Calm the disk head',
    area: 'Disk',
    difficulty: 2,
    scenario:
      'Requests: 95, 180, 34, 119, 11, 123, 62, 64. The head is at cylinder 50 of 0–199.',
    objective: 'Total head movement of at most 210 cylinders, without SSTF.',
    constraints: ['SSTF is banned because it can starve distant requests'],
    controls: [
      {
        key: 'algorithm',
        label: 'Algorithm',
        type: 'select',
        options: (['fcfs', 'scan', 'cscan', 'look', 'clook'] as const).map(
          (value) => ({
            value,
            label: DISK_NAMES[value],
          }),
        ),
        initial: 'fcfs',
      },
      {
        key: 'direction',
        label: 'Initial direction',
        type: 'select',
        options: [
          { value: '1', label: 'Towards 199' },
          { value: '-1', label: 'Towards 0' },
        ],
        initial: '1',
      },
    ],
    evaluate: (v) =>
      outcome([
        m(
          'Head movement',
          simulateDisk(v.algorithm as DiskAlgorithmId, {
            requests: [95, 180, 34, 119, 11, 123, 62, 64].map((cylinder) => ({
              cylinder,
            })),
            head: 50,
            direction: Number(v.direction) as 1 | -1,
            min: 0,
            max: 199,
          }).totalMovement,
          '≤',
          210,
        ),
      ]),
    hints: [
      'Which end is closer to the head?',
      'Do not travel to a physical end that has no request.',
    ],
    explanation:
      'LOOK towards 0 clears the two low requests first, then sweeps up once: 50→11 (39) and 11→180 (169), 208 in total. SCAN wastes the trip to cylinder 0.',
    solution: { algorithm: 'look', direction: '-1' },
  },
  {
    id: 'fit',
    title: 'Everything must fit',
    area: 'Memory',
    difficulty: 2,
    scenario: 'A 1000 KB memory serves a sequence of allocations and releases.',
    given: {
      head: ['Step', 'Operation'],
      rows: FRAG_OPS.map((o, i) => [
        i + 1,
        o.type === 'alloc' ? `allocate ${o.id}, ${o.size} KB` : `free ${o.id}`,
      ]),
    },
    objective: 'Complete all eight allocations.',
    constraints: ['No compaction'],
    controls: [
      {
        key: 'strategy',
        label: 'Strategy',
        type: 'select',
        options: (['first', 'next', 'best', 'worst'] as const).map((value) => ({
          value,
          label: FIT_NAMES[value],
        })),
        initial: 'worst',
      },
    ],
    evaluate: (v) => {
      const r = runFit(FRAG_OPS, v.strategy as FitStrategy, 1000);
      return outcome(
        [m('Failed allocations', r.failed, '=', 0)],
        r.log.find((l) => !l.ok)?.text,
      );
    },
    hints: [
      'F, G and H are 150, 160 and 240 KB. Which holes match them?',
      'Keep the large holes for the large requests.',
    ],
    explanation:
      'Best Fit gives each request the hole that fits it most tightly and preserves the biggest one for H. On other sequences Best Fit leaves many useless slivers; there is no universal winner.',
    solution: { strategy: 'best' },
  },
  {
    id: 'compaction',
    title: 'Make room',
    area: 'Memory',
    difficulty: 3,
    scenario:
      'Memory of 600 KB holds A(100), B(100), C(100), D(100), E(100), F(100). You may free exactly two of them, then optionally compact.',
    objective: 'Place a 200 KB process while copying at most 100 KB.',
    constraints: [
      'Free exactly two different blocks',
      'Copy cost = KB moved by compaction',
    ],
    controls: [
      {
        key: 'x',
        label: 'First block to free',
        type: 'select',
        options: [...'ABCDEF'].map((value) => ({ value, label: value })),
        initial: 'A',
      },
      {
        key: 'y',
        label: 'Second block to free',
        type: 'select',
        options: [...'ABCDEF'].map((value) => ({ value, label: value })),
        initial: 'C',
      },
      {
        key: 'compact',
        label: 'Compact?',
        type: 'select',
        options: [
          { value: 'no', label: 'No' },
          { value: 'yes', label: 'Yes' },
        ],
        initial: 'no',
      },
    ],
    evaluate: (v) => {
      let s = createContiguous(600);
      for (const id of 'ABCDEF') {
        const r = allocate(s, id, 100, 'first');
        if (r.ok) s = r.state;
      }
      for (const id of new Set([String(v.x), String(v.y)])) s = release(s, id);
      let moved = 0;
      if (v.compact === 'yes') ({ state: s, moved } = compact(s));
      const st = memoryStats(s);
      return outcome([
        {
          label: 'Blocks freed',
          value: String(v.x === v.y ? 1 : 2),
          target: '= 2',
          ok: v.x !== v.y,
        },
        m('Largest hole (KB)', st.largestHole, '≥', 200),
        m('Copied (KB)', moved, '≤', 100),
      ]);
    },
    hints: [
      'Adjacent holes merge by themselves.',
      'If the two holes touch, no copying is needed at all.',
    ],
    explanation:
      'Freeing neighbours lets coalescing create a 200 KB hole for free. Compaction works for any pair but pays for every block it slides.',
    solution: { x: 'E', y: 'F', compact: 'no' },
  },
];
