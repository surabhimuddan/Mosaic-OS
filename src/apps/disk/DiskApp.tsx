import { Shuffle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import type { AppProps } from '../../desktop/registry';
import { createRng, nextInt } from '../../kernel/core/RandomGenerator';
import {
  DISK_ALGORITHMS,
  type DiskAlgorithmId,
} from '../../kernel/core/SystemConfig';
import {
  DISK_NAMES,
  simulateDisk,
  type DiskRunInput,
  type DiskRunResult,
} from '../../kernel/io/DiskScheduler';
import { compareTransfer } from '../../kernel/io/PollingModel';
import { Hint } from '../../ui/Hint';
import { SavedExperiments } from '../../ui/SavedExperiments';
import { Bars, LineChart } from '../../ui/charts';
import {
  Button,
  DataTable,
  NumberField,
  Panel,
  Segmented,
  Select,
  Stats,
  Tabs,
  TextField,
} from '../../ui/controls';
import { num, pct } from '../../ui/format';
import { StepControls, useStepper } from '../../ui/stepper';
import { FileAllocationLab } from './FileAllocationLab';

type Tab = 'disk' | 'files' | 'polling';

export default function DiskApp({ params, act }: AppProps) {
  const [tab, setTab] = useState<Tab>((params.tab as Tab) ?? 'disk');
  return (
    <div className="app">
      <Tabs
        label="Disk Lab"
        value={tab}
        onChange={(t) => {
          setTab(t);
          act(`open ${t}`, [{ op: 'COMPUTE', ms: 1 }]);
        }}
        tabs={[
          { value: 'disk', label: 'Disk scheduling' },
          { value: 'files', label: 'File allocation' },
          { value: 'polling', label: 'Polling and interrupts' },
        ]}
      />
      <div className="page">
        {tab === 'disk' ? (
          <DiskLab />
        ) : tab === 'files' ? (
          <FileAllocationLab />
        ) : (
          <Polling />
        )}
      </div>
    </div>
  );
}

const savedSchema = z.object({
  text: z.string().max(2000),
  head: z.number().int(),
  max: z.number().int(),
  direction: z.enum(['1', '-1']),
  algorithm: z.enum(DISK_ALGORITHMS),
});

const parse = (text: string) => {
  const parts = text
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (!parts.length) throw new Error('Enter at least one cylinder.');
  if (parts.length > 100) throw new Error('At most 100 requests.');
  return parts.map((x) => {
    const m = /^(\d{1,5})(?:@(\d{1,5}))?$/.exec(x);
    if (!m)
      throw new Error(
        `"${x}" is not a cylinder. Write 98, or 98@20 for a request that arrives at 20 ms.`,
      );
    return { cylinder: Number(m[1]), arrival: Number(m[2] ?? 0) };
  });
};

export function DiskLab() {
  const [text, setText] = useState('98 183 37 122 14 124 65 67');
  const [head, setHead] = useState(53);
  const [max, setMax] = useState(199);
  const [direction, setDirection] = useState<'1' | '-1'>('1');
  const [algorithm, setAlgorithm] = useState<DiskAlgorithmId>('sstf');
  const [seed, setSeed] = useState(1);
  const run = useMemo((): {
    all?: Record<DiskAlgorithmId, DiskRunResult>;
    input?: DiskRunInput;
    error?: string;
  } => {
    try {
      const input: DiskRunInput = {
        requests: parse(text),
        head,
        direction: direction === '1' ? 1 : -1,
        min: 0,
        max,
        serviceMs: 2,
      };
      return {
        input,
        all: Object.fromEntries(
          DISK_ALGORITHMS.map((a) => [a, simulateDisk(a, input)]),
        ) as Record<DiskAlgorithmId, DiskRunResult>,
      };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [text, head, max, direction]);
  const r = run.all?.[algorithm];
  const random = () => {
    const g = createRng(seed * 97);
    setText(Array.from({ length: 10 }, () => nextInt(g, 0, max)).join(' '));
    setSeed(seed + 1);
  };
  return (
    <>
      <div className="toolbar">
        <div className="grow" style={{ minWidth: 240 }}>
          <TextField
            mono
            label="Requested cylinders, in arrival order"
            value={text}
            onChange={setText}
            invalid={Boolean(run.error)}
          />
        </div>
        <Button onClick={random}>
          <Shuffle size={13} /> Random
        </Button>
        <NumberField
          label="Head starts at"
          value={head}
          min={0}
          max={99999}
          onChange={setHead}
        />
        <NumberField
          label="Last cylinder"
          value={max}
          min={1}
          max={99999}
          onChange={setMax}
        />
        <Segmented
          label="Direction"
          value={direction}
          onChange={setDirection}
          options={[
            { value: '1', label: 'Up' },
            { value: '-1', label: 'Down' },
          ]}
        />
        <Select
          label="Algorithm"
          value={algorithm}
          onChange={setAlgorithm}
          options={DISK_ALGORITHMS.map((value) => ({
            value,
            label: DISK_NAMES[value],
          }))}
        />
      </div>
      {run.error && <p className="note bad">{run.error}</p>}
      {r && run.input && run.all && (
        <>
          <Movement r={r} input={run.input} />
          <div className="cols wide">
            <Panel title="Same requests, every algorithm">
              <Bars
                title="Total head movement (cylinders)"
                best="min"
                items={DISK_ALGORITHMS.map((a) => ({
                  label: DISK_NAMES[a],
                  value: run.all![a].totalMovement,
                  color: a === algorithm ? 'var(--c1)' : 'var(--c0)',
                }))}
              />
              <Bars
                title="Longest wait (ms)"
                best="min"
                items={DISK_ALGORITHMS.map((a) => ({
                  label: DISK_NAMES[a],
                  value: run.all![a].maxWaitMs,
                  color: a === algorithm ? 'var(--c1)' : 'var(--c0)',
                }))}
              />
              <Hint>
                SSTF often moves least, but a request far from the busy area can
                wait indefinitely while closer ones keep arriving. The sweeping
                algorithms bound that wait.
              </Hint>
            </Panel>
            <Panel title="Steps">
              <DataTable
                columns={[
                  {
                    key: 'c',
                    label: 'Cylinder',
                    num: true,
                    cell: (s) => s.cylinder,
                  },
                  {
                    key: 'd',
                    label: 'Moves',
                    num: true,
                    cell: (s) => s.distance,
                  },
                  { key: 't', label: 'Total', num: true, cell: (s) => s.total },
                  {
                    key: 'r',
                    label: 'Why',
                    cell: (s) => <span className="small">{s.reason}</span>,
                  },
                ]}
                rows={r.steps}
              />
            </Panel>
          </div>
        </>
      )}
      <SavedExperiments
        kind="disk"
        data={{ text, head, max, direction, algorithm }}
        onLoad={(d) => {
          const s = savedSchema.parse(d);
          setText(s.text);
          setHead(s.head);
          setMax(s.max);
          setDirection(s.direction);
          setAlgorithm(s.algorithm);
        }}
      />
      <p className="small muted">
        This models a moving-head disk with 1 ms per cylinder and 2 ms per
        transfer. A solid-state drive has no head, so ordering by cylinder does
        not apply to it. SCAN and C-SCAN travel to the last cylinder, and the
        return sweep of C-SCAN and C-LOOK counts as movement.
      </p>
    </>
  );
}

export function Movement({
  r,
  input,
}: {
  r: DiskRunResult;
  input: DiskRunInput;
}) {
  const s = useStepper(r.steps.length + 1, r, 'last', 800);
  const W = 620;
  const L = 14;
  const x = (c: number) =>
    L + ((W - 2 * L) * (c - input.min)) / (input.max - input.min);
  const rowH = Math.max(13, Math.min(24, 260 / Math.max(1, r.steps.length)));
  const y = (i: number) => 62 + i * rowH;
  const step = s.index ? r.steps[s.index - 1] : null;
  const head = step?.cylinder ?? input.head;
  const lines = r.steps.slice(0, s.index).map((st, i) => {
    const pts = [st.from, ...st.path];
    return pts
      .map((c, k) => `${x(c)},${y(i + k / (pts.length - 1 || 1))}`)
      .join(' ');
  });
  const height = y(r.steps.length) + 18;
  return (
    <Panel
      title={`${DISK_NAMES[r.algorithm]}: ${r.totalMovement} cylinders in total`}
    >
      <Stats
        items={[
          ['head movement so far', step?.total ?? 0],
          ['average per request', num(r.averageMovement)],
          ['average wait (ms)', num(r.averageWaitMs)],
          ['longest wait (ms)', num(r.maxWaitMs)],
        ]}
      />
      <svg
        viewBox={`0 0 ${W} ${height}`}
        className="disk-move"
        role="img"
        aria-label={`Head order: ${input.head}, ${r.order.join(', ')}`}
      >
        <rect
          x={L}
          y={24}
          width={W - 2 * L}
          height={10}
          fill="var(--sunken)"
          stroke="var(--border-strong)"
        />
        {input.requests.map((q, i) => (
          <line
            key={i}
            x1={x(q.cylinder)}
            x2={x(q.cylinder)}
            y1={20}
            y2={height - 18}
            stroke="var(--border)"
          />
        ))}
        {[input.min, input.max].map((c, i) => (
          <text key={c} x={x(c)} y={13} textAnchor={i ? 'end' : 'start'}>
            {c}
          </text>
        ))}
        <g
          className="token"
          style={{ transform: `translate(${x(head)}px, 0px)` }}
        >
          <path d="M-7 14 h14 v8 l-7 9 l-7 -9 z" fill="var(--c4)" />
        </g>
        {lines.map((p, i) => (
          <polyline
            key={i}
            points={p}
            fill="none"
            stroke={i === s.index - 1 ? 'var(--c4)' : 'var(--c1)'}
            strokeWidth={2}
          />
        ))}
        <circle cx={x(input.head)} cy={y(0)} r={4} fill="var(--text)" />
        {r.steps.slice(0, s.index).map((st, i) => (
          <g key={i}>
            <circle
              cx={x(st.cylinder)}
              cy={y(i + 1)}
              r={4}
              fill={i === s.index - 1 ? 'var(--c4)' : 'var(--c1)'}
              stroke="var(--window)"
            />
            <text
              x={x(st.cylinder) + (st.cylinder > input.max * 0.9 ? -8 : 8)}
              y={y(i + 1) + 4}
              textAnchor={st.cylinder > input.max * 0.9 ? 'end' : 'start'}
            >
              {st.cylinder}
            </text>
          </g>
        ))}
      </svg>
      <StepControls s={s} noun="Move" />
      <p>{step ? step.reason : `The head rests at ${input.head}.`}</p>
    </Panel>
  );
}

function Polling() {
  const [device, setDevice] = useState(200);
  const [units, setUnits] = useState(100);
  const [poll, setPoll] = useState(1);
  const [gap, setGap] = useState(0);
  const [irq, setIrq] = useState(5);
  const model = {
    deviceUs: device,
    units,
    pollUs: poll,
    pollIntervalUs: gap,
    interruptUs: irq,
  };
  const r = compareTransfer(model);
  const xs = [5, 10, 20, 50, 100, 200, 500, 1000];
  const sweep = xs.map((deviceUs) => compareTransfer({ ...model, deviceUs }));
  return (
    <>
      <div className="toolbar">
        <NumberField
          label="Device time per unit (µs)"
          value={device}
          min={1}
          max={100000}
          onChange={setDevice}
        />
        <NumberField
          label="Units"
          value={units}
          min={1}
          max={10000}
          onChange={setUnits}
        />
        <NumberField
          label="One status check (µs)"
          value={poll}
          min={1}
          max={1000}
          onChange={setPoll}
        />
        <NumberField
          label="Pause between checks (µs)"
          value={gap}
          min={0}
          max={100000}
          onChange={setGap}
        />
        <NumberField
          label="One interrupt (µs)"
          value={irq}
          min={0}
          max={1000}
          onChange={setIrq}
        />
      </div>
      <Panel title="Cost of the transfer">
        <DataTable
          columns={[
            {
              key: 'm',
              label: 'Method',
              cell: ([name]) => <strong>{name}</strong>,
            },
            {
              key: 'e',
              label: 'Checks or interrupts',
              num: true,
              cell: ([, c]) => c.events.toLocaleString('en'),
            },
            {
              key: 'c',
              label: 'CPU time (µs)',
              num: true,
              cell: ([, c]) => c.cpuUs.toLocaleString('en'),
            },
            {
              key: 's',
              label: 'CPU share',
              num: true,
              cell: ([, c]) => pct(c.cpuShare),
            },
            {
              key: 'l',
              label: 'Reaction delay (µs)',
              num: true,
              cell: ([, c]) => num(c.latencyUs),
            },
            {
              key: 't',
              label: 'Total time (µs)',
              num: true,
              cell: ([, c]) => c.elapsedUs.toLocaleString('en'),
            },
          ]}
          rows={[
            ['Polling', r.polling] as const,
            ['Interrupts', r.interrupts] as const,
          ]}
          rowKey={([n]) => n}
        />
        <LineChart
          title="CPU share by device speed"
          x={xs}
          xLabel="µs per unit"
          max={1}
          format={(v) => pct(v, 0)}
          series={[
            {
              name: 'polling',
              color: 'var(--c2)',
              values: sweep.map((q) => q.polling.cpuShare),
            },
            {
              name: 'interrupts',
              color: 'var(--c1)',
              values: sweep.map((q) => q.interrupts.cpuShare),
            },
          ]}
        />
        <Hint>
          Busy polling keeps the CPU occupied however slow the device is. For a
          very fast device the interrupt overhead itself becomes the problem,
          which is why fast network and storage drivers switch to polling under
          load.
        </Hint>
      </Panel>
    </>
  );
}
