import { useMemo, useState } from 'react';
import {
  buddyAllocate,
  buddyFree,
  createBuddy,
  type BuddyState,
} from '../../kernel/memory/BuddyAllocator';
import {
  FIT_NAMES,
  FIT_STRATEGIES,
  allocate,
  compact,
  createContiguous,
  memoryStats,
  release,
  runFit,
  type ContiguousState,
  type FitStrategy,
  type MemoryOp,
} from '../../kernel/memory/ContiguousAllocation';
import { Hint } from '../../ui/Hint';
import { Bars } from '../../ui/charts';
import {
  Button,
  DataTable,
  NumberField,
  Panel,
  Select,
  Stats,
} from '../../ui/controls';
import { hue, num, pct } from '../../ui/format';

interface Bar {
  start: number;
  size: number;
  owner: string | null;
  requested: number;
}

const ownerHue = (owner: string) =>
  hue([...owner].reduce((a, c) => a + c.charCodeAt(0), 0) - 65);

// hatched = internal fragmentation
function MemoryBar({
  blocks,
  total,
  onPick,
}: {
  blocks: Bar[];
  total: number;
  onPick?: (owner: string) => void;
}) {
  return (
    <div>
      <div
        className="mem-map"
        role="group"
        aria-label={`Memory of ${total} KB`}
      >
        {blocks.map((b) => {
          const waste = b.owner ? b.size - b.requested : 0;
          const label = b.owner
            ? `${b.owner} ${b.size} KB block at ${b.start}, ${b.requested} KB requested${onPick && b.owner !== 'kernel' ? '. Select to free it' : ''}`
            : `free ${b.size} KB hole at ${b.start}`;
          return (
            <button
              key={b.start}
              type="button"
              className={b.owner ? 'used' : 'hole'}
              style={{
                flexGrow: b.size,
                ['--cell' as string]:
                  b.owner === 'kernel'
                    ? 'var(--c0)'
                    : b.owner
                      ? ownerHue(b.owner)
                      : undefined,
              }}
              title={label}
              aria-label={label}
              disabled={!onPick || !b.owner || b.owner === 'kernel'}
              onClick={() => b.owner && onPick?.(b.owner)}
            >
              <strong>{b.owner ?? 'free'}</strong> <small>{b.size}</small>
              {waste > 0 && (
                <i style={{ width: `${(100 * waste) / b.size}%` }} />
              )}
            </button>
          );
        })}
      </div>
      <div className="row spread mono small muted">
        <span>0</span>
        <span>{total} KB</span>
      </div>
    </div>
  );
}

const TOTAL = 1024;
const START: MemoryOp[] = [
  { type: 'alloc', id: 'A', size: 180 },
  { type: 'alloc', id: 'B', size: 90 },
  { type: 'alloc', id: 'C', size: 240 },
  { type: 'alloc', id: 'D', size: 60 },
  { type: 'alloc', id: 'E', size: 130 },
  { type: 'free', id: 'B' },
  { type: 'free', id: 'D' },
];
// A..Z, then P26, P27, ...
export function nextName(used: Set<string>): string {
  for (let i = 0; ; i++) {
    const name = i < 26 ? String.fromCharCode(65 + i) : `P${i}`;
    if (!used.has(name)) return name;
  }
}

export type MemoryStep = MemoryOp | { type: 'compact' };

// replays the same requests when the strategy changes
export function replaySteps(
  steps: MemoryStep[],
  strategy: FitStrategy,
  unit: number,
) {
  let s: ContiguousState = createContiguous(TOTAL, unit);
  const log: { text: string; ok: boolean }[] = [];
  let moved = 0;
  for (const o of steps) {
    if (o.type === 'compact') {
      const c = compact(s);
      s = c.state;
      moved += c.moved;
      log.push({
        ok: true,
        text: `Compaction moved ${c.moved} KB and merged all holes`,
      });
    } else if (o.type === 'free') {
      // this strategy may have refused the request
      const there = s.blocks.some((b) => b.owner === o.id);
      if (there) s = release(s, o.id);
      log.push({
        ok: true,
        text: there
          ? `Freed ${o.id}`
          : `${o.id} was refused, so there is nothing to free`,
      });
    } else {
      const r = allocate(s, o.id, o.size, strategy);
      if (r.ok) s = r.state;
      log.push({
        ok: r.ok,
        text: r.ok
          ? r.explanation
          : `${o.id} (${o.size} KB) refused: ${r.reason}${r.compactionWouldHelp ? '. Compaction would make room.' : ''}`,
      });
    }
  }
  return { s, log, moved, stats: memoryStats(s) };
}

export function Contiguous() {
  const [ops, setOps] = useState<MemoryStep[]>(START);
  const [strategy, setStrategy] = useState<FitStrategy>('first');
  const [unit, setUnit] = useState('1');
  const [size, setSize] = useState(70);
  const view = useMemo(
    () => replaySteps(ops, strategy, Number(unit)),
    [ops, strategy, unit],
  );
  const used = new Set(ops.flatMap((o) => (o.type === 'alloc' ? [o.id] : [])));
  const all = useMemo(() => {
    const requests = ops.filter((o) => o.type !== 'compact');
    return FIT_STRATEGIES.map((f) => runFit(requests, f, TOTAL, Number(unit)));
  }, [ops, unit]);
  const free = (id: string) => setOps([...ops, { type: 'free', id }]);
  return (
    <div className="page">
      <div className="toolbar">
        <Select
          label="Strategy"
          value={strategy}
          onChange={setStrategy}
          options={FIT_STRATEGIES.map((value) => ({
            value,
            label: FIT_NAMES[value],
          }))}
        />
        <Select
          label="Allocation unit"
          value={unit}
          onChange={setUnit}
          options={['1', '16', '64'].map((value) => ({
            value,
            label: `${value} KB`,
          }))}
        />
        <NumberField
          label="New process (KB)"
          value={size}
          min={1}
          max={TOTAL}
          onChange={setSize}
        />
        <Button
          kind="primary"
          onClick={() =>
            setOps([...ops, { type: 'alloc', id: nextName(used), size }])
          }
        >
          Allocate
        </Button>
        <Button
          disabled={!ops.length || ops.at(-1)?.type === 'compact'}
          onClick={() => setOps([...ops, { type: 'compact' }])}
        >
          Compact
        </Button>
        <Button disabled={!ops.length} onClick={() => setOps(ops.slice(0, -1))}>
          Undo
        </Button>
        <Button onClick={() => setOps([])}>Clear</Button>
      </div>
      <Panel title="Memory map">
        <MemoryBar blocks={view.s.blocks} total={TOTAL} onPick={free} />
        <Stats
          items={[
            ['free (KB)', view.stats.free],
            ['holes', view.stats.holes],
            ['largest hole (KB)', view.stats.largestHole],
            ['external fragmentation', pct(view.stats.externalIndex)],
            ['internal fragmentation (KB)', view.stats.internal],
            ['moved by compaction (KB)', view.moved],
          ]}
        />
        <Hint>
          Select a block to free it; neighbouring holes merge at once. External
          fragmentation here is 1 − largest hole / free memory: 0% means all
          free memory is in one piece.
        </Hint>
      </Panel>
      <div className="cols wide">
        <Panel title="What happened">
          <ol
            className="plain small"
            style={{ maxHeight: 220, overflow: 'auto' }}
          >
            {[...view.log].reverse().map((l, i) => (
              <li key={i} className={l.ok ? '' : 'bad-text'}>
                {l.text}
              </li>
            ))}
          </ol>
        </Panel>
        <Panel title="The same requests under each strategy (no compaction)">
          <DataTable
            columns={[
              {
                key: 's',
                label: 'Strategy',
                cell: (r) => FIT_NAMES[r.strategy],
              },
              { key: 'f', label: 'Refused', num: true, cell: (r) => r.failed },
              {
                key: 'p',
                label: 'Holes examined',
                num: true,
                cell: (r) => r.probes,
              },
              {
                key: 'e',
                label: 'Mean ext. fragm.',
                num: true,
                cell: (r) => pct(r.meanExternalIndex),
              },
            ]}
            rows={all}
            rowKey={(r) => r.strategy}
          />
        </Panel>
      </div>
    </div>
  );
}

const EMPTY_BUDDY = {
  s: createBuddy(1024, 32),
  text: 'One free block of 1024 KB. Requests are rounded up to a power of two.',
};

export function Buddy() {
  const [states, setStates] = useState<{ s: BuddyState; text: string }[]>([
    EMPTY_BUDDY,
  ]);
  const [size, setSize] = useState(100);
  const [error, setError] = useState<string | null>(null);
  const { s, text } = states[states.length - 1];
  const owners = new Set(s.blocks.filter((b) => b.owner).map((b) => b.owner!));
  const lost = s.blocks.reduce(
    (a, b) => a + (b.owner ? b.size - b.requested : 0),
    0,
  );
  const push = (next: { s: BuddyState; text: string }) => {
    setStates([...states, next].slice(-100));
    setError(null);
  };
  return (
    <div className="page">
      <div className="toolbar">
        <NumberField
          label="Request (KB)"
          value={size}
          min={1}
          max={1024}
          onChange={setSize}
        />
        <Button
          kind="primary"
          onClick={() => {
            const r = buddyAllocate(s, nextName(owners), size);
            if ('error' in r) setError(r.error);
            else push({ s: r.state, text: r.explanation });
          }}
        >
          Allocate
        </Button>
        <Button
          disabled={states.length < 2}
          onClick={() => {
            setStates(states.slice(0, -1));
            setError(null);
          }}
        >
          Undo
        </Button>
        <Button
          onClick={() => {
            setStates([EMPTY_BUDDY]);
            setError(null);
          }}
        >
          Reset
        </Button>
      </div>
      <Panel title="Memory map">
        <MemoryBar
          blocks={s.blocks}
          total={s.total}
          onPick={(id) => {
            const r = buddyFree(s, id);
            push({
              s: r.state,
              text: `Freed ${id}. ${r.merges ? `${r.merges} merge${r.merges > 1 ? 's' : ''} with free buddies followed.` : 'Its buddy is in use or split, so nothing merged.'}`,
            });
          }}
        />
        <p className={`note ${error ? 'bad' : ''}`}>{error ?? text}</p>
        <Stats
          items={[
            ['blocks', s.blocks.length],
            ['internal fragmentation (KB)', lost],
            [
              'free (KB)',
              s.blocks.reduce((a, b) => a + (b.owner ? 0 : b.size), 0),
            ],
          ]}
        />
      </Panel>
      <Panel title="Free lists by size">
        <Bars
          title="Free blocks"
          items={Array.from(
            { length: Math.log2(s.total / s.min) + 1 },
            (_, i) => s.min * 2 ** i,
          ).map((z) => ({
            label: `${z} KB`,
            value: s.blocks.filter((b) => !b.owner && b.size === z).length,
          }))}
          format={(v) => num(v)}
        />
        <Hint>
          Two blocks are buddies when their addresses differ only in the bit
          equal to their size: buddy = start XOR size. That test makes merging
          fast, and rounding up is the price.
        </Hint>
      </Panel>
    </div>
  );
}
