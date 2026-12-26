import { useMemo, useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import { createRng, nextInt } from '../../kernel/core/RandomGenerator';
import {
  DISK_ALGORITHMS,
  REPLACEMENT_POLICIES,
  SCHEDULERS,
} from '../../kernel/core/SystemConfig';
import { DISK_NAMES, simulateDisk } from '../../kernel/io/DiskScheduler';
import {
  FIT_NAMES,
  FIT_STRATEGIES,
  runFit,
  type MemoryOp,
} from '../../kernel/memory/ContiguousAllocation';
import { simulateReplacement } from '../../kernel/memory/PageReplacement';
import { POLICIES } from '../../kernel/scheduling';
import { runCpuLab, type JobSpec } from '../../kernel/scheduling/CpuLab';
import { Bars } from '../../ui/charts';
import {
  Button,
  DataTable,
  NumberField,
  Panel,
  Segmented,
  Select,
  Tabs,
} from '../../ui/controls';
import { download, hue, num, pct, plural } from '../../ui/format';

// lower is always better
interface Entry {
  id: string;
  name: string;
  scores: number[];
  strength: string;
  weakness: string;
}
interface Arena {
  measures: { name: string; format: (v: number) => string }[];
  workloads: Record<string, string>;
  run: (
    workload: string,
    seed: number,
    size: number,
  ) => { entries: Entry[]; input: string };
  sizeLabel: string;
  size: [number, number, number];
}

const TRAITS: Record<string, [string, string]> = {
  fcfs: ['Simple and starvation-free', 'Short jobs queue behind long ones'],
  sjf: [
    'Lowest average wait without preemption',
    'Must know burst lengths; long jobs can starve',
  ],
  srtf: ['Lowest average wait of all', 'Long jobs can starve; more switches'],
  rr: [
    'Quick first response for everyone',
    'Turnaround suffers; depends on the quantum',
  ],
  priority: ['Important work goes first', 'Low priorities can starve'],
  'priority-preemptive': [
    'Urgent work starts at once',
    'Low priorities can starve',
  ],
  'priority-aging': [
    'Priorities without starvation',
    'Aging rate needs tuning',
  ],
  mlq: [
    'Separates kinds of work',
    'Lower queues can starve; classes are fixed',
  ],
  mlfq: ['Learns which jobs are short', 'Many parameters; can be gamed'],
  hrrn: [
    'Favours short jobs, never starves',
    'Not preemptive; must know burst lengths',
  ],
  'd-fcfs': ['Fair, in order', 'Head swings across the disk'],
  sstf: ['Little movement', 'Distant requests can starve'],
  scan: [
    'Bounded wait, little movement',
    'Runs to the end even if nothing is there',
  ],
  cscan: ['Even waiting times', 'Pays for the empty return sweep'],
  look: [
    'SCAN without the useless end run',
    'Edges wait longer than the middle',
  ],
  clook: ['Even waits, shorter sweeps', 'Return sweep moves without serving'],
  fifo: ['Trivial to implement', 'Evicts busy pages; Belady’s anomaly'],
  lru: ['Follows locality well', 'Exact version is costly in hardware'],
  optimal: [
    'Fewest faults possible',
    'Needs the future: a yardstick, not a policy',
  ],
  'second-chance': ['Cheap approximation of LRU', 'One bit of history only'],
  clock: [
    'Second chance without moving pages',
    'Becomes FIFO when all pages are used',
  ],
  lfu: ['Keeps popular pages', 'Old popularity lingers'],
  random: ['No bookkeeping at all', 'Ignores every pattern'],
  first: ['Fast search', 'Small holes gather at the start'],
  best: ['Keeps large holes intact', 'Leaves tiny unusable holes; full search'],
  worst: ['Leftovers stay usable', 'Destroys the large holes'],
  next: ['Fast, spreads the load', 'Breaks up the large block at the end'],
};
const entry = (
  id: string,
  name: string,
  scores: number[],
  key = id,
): Entry => ({
  id,
  name,
  scores,
  strength: TRAITS[key][0],
  weakness: TRAITS[key][1],
});

const ARENAS: Record<'cpu' | 'pages' | 'disk' | 'memory', Arena> = {
  cpu: {
    measures: [
      { name: 'Average waiting (ms)', format: num },
      { name: 'Average response (ms)', format: num },
      { name: 'Longest wait (ms)', format: num },
      { name: 'Context switches', format: num },
    ],
    workloads: {
      mixed: 'Mixed lengths',
      interactive: 'Mostly short, with I/O',
      batch: 'Long batch jobs',
      convoy: 'One giant, many tiny',
    },
    sizeLabel: 'Processes',
    size: [3, 20, 8],
    run: (w, seed, n) => {
      const r = createRng(seed);
      const jobs: JobSpec[] = Array.from({ length: n }, (_, i) => ({
        name: `J${i + 1}`,
        arrival: w === 'convoy' ? (i ? 1 : 0) : nextInt(r, 0, n * 2),
        priority: nextInt(r, 1, 9),
        queueClass: nextInt(r, 0, 2),
        bursts:
          w === 'interactive'
            ? [nextInt(r, 1, 4), nextInt(r, 4, 12), nextInt(r, 1, 4)]
            : w === 'batch'
              ? [nextInt(r, 15, 40)]
              : w === 'convoy'
                ? [i ? nextInt(r, 1, 3) : 50]
                : [nextInt(r, 1, 24)],
      }));
      return {
        input: jobs
          .map((j) => `${j.name}@${j.arrival}:${j.bursts.join('/')}`)
          .join('  '),
        entries: SCHEDULERS.map((s) => {
          const m = runCpuLab(jobs, {
            scheduler: s,
            quantum: 4,
            contextSwitchCost: 1,
          }).system;
          return entry(s, POLICIES[s].name, [
            m.avgWaiting ?? 0,
            m.avgResponse ?? 0,
            m.maxWaiting ?? 0,
            m.contextSwitches,
          ]);
        }),
      };
    },
  },
  pages: {
    measures: [
      { name: 'Page faults', format: num },
      { name: 'Dirty write-backs', format: num },
    ],
    workloads: {
      locality: 'Moving locality',
      loop: 'Loop larger than memory',
      random: 'Uniformly random',
      hot: 'A few hot pages',
    },
    sizeLabel: 'Frames',
    size: [2, 12, 4],
    run: (w, seed, frames) => {
      const r = createRng(seed);
      let base = 0;
      const refs = Array.from({ length: 120 }, (_, i) => {
        if (i % 20 === 0) base = nextInt(r, 0, 8);
        const page =
          w === 'locality'
            ? base + nextInt(r, 0, 3)
            : w === 'loop'
              ? i % (frames + 1)
              : w === 'random'
                ? nextInt(r, 0, 11)
                : nextInt(r, 0, 9) < 7
                  ? nextInt(r, 0, 2)
                  : nextInt(r, 3, 11);
        return { page, write: nextInt(r, 0, 3) === 0 };
      });
      return {
        input: refs.map((x) => `${x.page}${x.write ? 'w' : ''}`).join(' '),
        entries: REPLACEMENT_POLICIES.map((p) => {
          const x = simulateReplacement(refs, frames, p);
          return entry(
            p,
            p === 'optimal'
              ? 'Optimal (knows the future)'
              : {
                  fifo: 'FIFO',
                  lru: 'LRU',
                  'second-chance': 'Second chance',
                  clock: 'Clock',
                  lfu: 'LFU',
                  random: 'Random',
                }[p],
            [x.faults, x.dirtyEvictions],
          );
        }),
      };
    },
  },
  disk: {
    measures: [
      { name: 'Head movement (cylinders)', format: num },
      { name: 'Average wait (ms)', format: num },
      { name: 'Longest wait (ms)', format: num },
    ],
    workloads: {
      burst: 'All at once',
      stream: 'Arriving over time',
      cluster: 'Busy middle, one far request',
    },
    sizeLabel: 'Requests',
    size: [4, 60, 20],
    run: (w, seed, n) => {
      const r = createRng(seed);
      const requests = Array.from({ length: n }, (_, i) => ({
        cylinder:
          w === 'cluster'
            ? i === 0
              ? 195
              : nextInt(r, 60, 110)
            : nextInt(r, 0, 199),
        arrival: w === 'burst' ? 0 : i * 12,
      }));
      return {
        input: requests.map((q) => `${q.cylinder}@${q.arrival}`).join('  '),
        entries: DISK_ALGORITHMS.map((a) => {
          const x = simulateDisk(a, {
            requests,
            head: 80,
            direction: 1,
            min: 0,
            max: 199,
            serviceMs: 2,
          });
          return entry(
            a,
            DISK_NAMES[a],
            [x.totalMovement, x.averageWaitMs, x.maxWaitMs],
            a === 'fcfs' ? 'd-fcfs' : a,
          );
        }),
      };
    },
  },
  memory: {
    measures: [
      { name: 'Requests refused', format: num },
      { name: 'Mean external fragmentation', format: (v) => pct(v) },
      { name: 'Holes examined', format: num },
    ],
    workloads: {
      churn: 'Mixed sizes',
      small: 'Mostly small',
      large: 'Mostly large',
    },
    sizeLabel: 'Requests',
    size: [10, 200, 80],
    run: (w, seed, n) => {
      const r = createRng(seed);
      const live: string[] = [];
      const ops: MemoryOp[] = [];
      for (let i = 0; i < n; i++) {
        if (live.length > 3 && nextInt(r, 0, 99) < 45)
          ops.push({
            type: 'free',
            id: live.splice(nextInt(r, 0, live.length - 1), 1)[0],
          });
        else {
          const id = `p${i}`;
          live.push(id);
          ops.push({
            type: 'alloc',
            id,
            size:
              w === 'small'
                ? nextInt(r, 8, 60)
                : w === 'large'
                  ? nextInt(r, 80, 220)
                  : nextInt(r, 10, 180),
          });
        }
      }
      return {
        input: ops
          .map((o) => (o.type === 'alloc' ? `+${o.id}:${o.size}` : `-${o.id}`))
          .join('  '),
        entries: FIT_STRATEGIES.map((f) => {
          const x = runFit(ops, f, 1024);
          return entry(f, FIT_NAMES[f], [
            x.failed,
            x.meanExternalIndex,
            x.probes,
          ]);
        }),
      };
    },
  },
};
type ArenaId = keyof typeof ARENAS;

export default function BattleApp({ params, act }: AppProps) {
  const [id, setId] = useState<ArenaId>((params.arena as ArenaId) ?? 'cpu');
  return (
    <div className="app">
      <Tabs
        label="Algorithm Battle"
        value={id}
        onChange={(v) => {
          setId(v);
          act(`compare ${v}`, [{ op: 'COMPUTE', ms: 3 }]);
        }}
        tabs={[
          { value: 'cpu', label: 'CPU scheduling' },
          { value: 'pages', label: 'Page replacement' },
          { value: 'disk', label: 'Disk scheduling' },
          { value: 'memory', label: 'Contiguous allocation' },
        ]}
      />
      <ArenaView key={id} id={id} />
    </div>
  );
}

function ArenaView({ id }: { id: ArenaId }) {
  const arena = ARENAS[id];
  const [workload, setWorkload] = useState(Object.keys(arena.workloads)[0]);
  const [seed, setSeed] = useState(7);
  const [size, setSize] = useState(arena.size[2]);
  const [measure, setMeasure] = useState('0');
  const { entries, input } = useMemo(
    () => arena.run(workload, seed, size),
    [arena, workload, seed, size],
  );
  const k = Number(measure);
  const best = arena.measures.map((_, i) =>
    Math.min(...entries.map((e) => e.scores[i])),
  );
  // repeat with other seeds so one lucky workload doesn't decide
  const wins = useMemo(() => {
    const w = new Map<string, number>();
    for (let s = 1; s <= 40; s++) {
      const es = arena
        .run(workload, s * 101, size)
        .entries.filter((e) => e.id !== 'optimal');
      const m = Math.min(...es.map((e) => e.scores[k]));
      for (const e of es)
        if (e.scores[k] === m) w.set(e.id, (w.get(e.id) ?? 0) + 1);
    }
    return w;
  }, [arena, workload, size, k]);
  const winners = entries
    .filter((e) => e.scores[k] === best[k])
    .map((e) => e.name);
  return (
    <div className="page">
      <div className="toolbar">
        <Select
          label="Workload"
          value={workload}
          onChange={setWorkload}
          options={Object.entries(arena.workloads).map(([value, label]) => ({
            value,
            label,
          }))}
        />
        <NumberField
          label={arena.sizeLabel}
          value={size}
          min={arena.size[0]}
          max={arena.size[1]}
          onChange={setSize}
        />
        <NumberField
          label="Seed"
          value={seed}
          min={1}
          max={999999}
          onChange={setSeed}
        />
        <Button onClick={() => setSeed((seed * 31 + 17) % 100000)}>
          New workload
        </Button>
        <Button
          onClick={() =>
            download(
              `mosaic-battle-${id}.csv`,
              [
                ['algorithm', ...arena.measures.map((m) => m.name)],
                ...entries.map((e) => [e.name, ...e.scores]),
              ]
                .map((r) => r.map((c) => `"${c}"`).join(','))
                .join('\n'),
              'text/csv',
            )
          }
        >
          Export CSV
        </Button>
      </div>
      <Segmented
        label="Judge by"
        value={measure}
        onChange={setMeasure}
        options={arena.measures.map((m, i) => ({
          value: String(i),
          label: m.name,
        }))}
      />
      <div className="cols wide">
        <Panel title="This workload">
          <Bars
            title={arena.measures[k].name}
            best="min"
            format={arena.measures[k].format}
            items={entries.map((e) => ({
              label: e.name,
              value: e.scores[k],
              color: e.scores[k] === best[k] ? hue(0) : 'var(--c0)',
            }))}
          />
          <p>
            {winners.length > 2
              ? `${winners.length} algorithms tie for best`
              : `${winners.join(' and ')} ${winners.length === 1 ? 'does' : 'do'} best`}{' '}
            on this input by this measure. All contenders received identical
            input.
          </p>
        </Panel>
        <Panel title="Forty workloads of the same kind">
          <Bars
            title="Times best or tied for best"
            items={entries
              .filter((e) => e.id !== 'optimal')
              .map((e) => ({
                label: e.name,
                value: wins.get(e.id) ?? 0,
                color: 'var(--c3)',
              }))}
          />
          <p className="small muted">
            Judge by another measure or choose another workload and the order
            changes. No algorithm is best at everything.
            {id === 'pages' &&
              ' Optimal is left out because it cannot be implemented.'}
          </p>
        </Panel>
      </div>
      <DataTable
        caption="Scorecard, lower is better"
        columns={[
          {
            key: 'n',
            label: 'Algorithm',
            cell: (e: Entry) => <strong>{e.name}</strong>,
          },
          ...arena.measures.map((m, i) => ({
            key: m.name,
            label: m.name,
            num: true,
            cell: (e: Entry) => (
              <span className={e.scores[i] === best[i] ? 'best' : ''}>
                {m.format(e.scores[i])}
              </span>
            ),
          })),
          { key: 's', label: 'Strength', cell: (e: Entry) => e.strength },
          { key: 'w', label: 'Weakness', cell: (e: Entry) => e.weakness },
        ]}
        rows={entries}
        rowKey={(e) => e.id}
      />
      <details>
        <summary>
          The exact input ({plural(input.split(/\s+/).length, 'item')})
        </summary>
        <p className="formula" style={{ whiteSpace: 'normal' }}>
          {input}
        </p>
      </details>
    </div>
  );
}
