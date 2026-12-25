import { Plus, Shuffle, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import type { AppProps } from '../../desktop/registry';
import { createRng, nextInt } from '../../kernel/core/RandomGenerator';
import { SCHEDULERS, type SchedulerId } from '../../kernel/core/SystemConfig';
import type { LogEvent } from '../../kernel/core/EventTypes';
import type { GanttSegment } from '../../kernel/metrics/Timeline';
import { POLICIES } from '../../kernel/scheduling';
import { parseBursts, runCpuLab, type CpuRunResult, type JobSpec } from '../../kernel/scheduling/CpuLab';
import { Gantt, type GanttMarker } from '../../ui/Gantt';
import { Hint } from '../../ui/Hint';
import { SavedExperiments } from '../../ui/SavedExperiments';
import { LineChart } from '../../ui/charts';
import { Button, DataTable, IconButton, NumberField, Panel, Select, Stats, Tabs } from '../../ui/controls';
import { hue, num, pct } from '../../ui/format';
import { EventList, Why } from '../../ui/kernelViews';
import { StepControls, useStepper } from '../../ui/stepper';

export const labColor = (pid: number) => hue(pid - 1);

interface Row {
  name: string;
  arrival: number;
  bursts: string;
  priority: number;
  queueClass: number;
}

const row = (name: string, arrival: number, bursts: string, priority = 1, queueClass = 0): Row => ({
  name,
  arrival,
  bursts,
  priority,
  queueClass,
});

export const PRESETS: Record<
  string,
  { label: string; rows: Row[]; scheduler?: SchedulerId; quantum?: number }
> = {
  textbook: {
    label: 'Textbook: four staggered jobs',
    rows: [row('P1', 0, '8', 3), row('P2', 1, '4', 1), row('P3', 2, '9', 4), row('P4', 3, '5', 2)],
  },
  convoy: {
    label: 'Convoy: one long job first',
    rows: [row('long', 0, '24', 3), row('short1', 0, '3', 1), row('short2', 0, '3', 2)],
    scheduler: 'fcfs',
  },
  io: {
    label: 'Mixed CPU and I/O bursts',
    rows: [row('editor', 0, '2 6 2 6 2', 1), row('render', 0, '16', 3, 1), row('backup', 1, '4 8 4', 2, 1)],
  },
  starve: {
    label: 'Starvation under priority',
    rows: [row('low', 0, '6', 9), ...Array.from({ length: 6 }, (_, i) => row(`high${i + 1}`, i * 3, '3', 1))],
    scheduler: 'priority-preemptive',
  },
  queues: {
    label: 'Foreground and batch classes',
    rows: [
      row('ui1', 0, '3', 1, 0),
      row('ui2', 4, '3', 1, 0),
      row('compile', 0, '14', 2, 1),
      row('index', 1, '10', 3, 2),
    ],
    scheduler: 'mlq',
  },
};

const saved = z.object({
  rows: z
    .array(
      z.object({
        name: z.string().max(40),
        arrival: z.number().int(),
        bursts: z.string().max(400),
        priority: z.number().int(),
        queueClass: z.number().int(),
      }),
    )
    .max(60),
  scheduler: z.enum(SCHEDULERS),
  quantum: z.number().int(),
  switchCost: z.number().int(),
});

export default function SchedulerApp({ act, params }: Pick<AppProps, 'act' | 'params'>) {
  const preset = PRESETS[params.preset ?? 'textbook'] ?? PRESETS.textbook;
  const [rows, setRows] = useState<Row[]>(preset.rows);
  const [scheduler, setScheduler] = useState<SchedulerId>(
    (params.scheduler as SchedulerId) ?? preset.scheduler ?? 'rr',
  );
  const [quantum, setQuantum] = useState(preset.quantum ?? 3);
  const [switchCost, setSwitchCost] = useState(0);
  const [cores, setCores] = useState(1);
  const [aging, setAging] = useState(5);
  const [order, setOrder] = useState<'lower' | 'higher'>('lower');
  const [seed, setSeed] = useState(1);
  const [tab, setTab] = useState<'run' | 'compare' | 'quantum'>('run');

  const { jobs, error } = useMemo(() => {
    try {
      const parsed: JobSpec[] = rows.map((r) => ({
        name: r.name.trim() || '?',
        arrival: r.arrival,
        bursts: parseBursts(r.bursts),
        priority: r.priority,
        queueClass: r.queueClass,
      }));
      return { jobs: parsed, error: null };
    } catch (e) {
      return { jobs: null, error: (e as Error).message };
    }
  }, [rows]);
  const config = useMemo(
    () => ({
      scheduler,
      quantum,
      contextSwitchCost: switchCost,
      cores,
      agingInterval: aging,
      priorityOrder: order,
    }),
    [scheduler, quantum, switchCost, cores, aging, order],
  );
  const run = useMemo((): { result?: CpuRunResult; error?: string } => {
    if (!jobs) return { error: error ?? 'invalid input' };
    try {
      return { result: runCpuLab(jobs, config) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [jobs, config, error]);

  const edit = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const randomise = () => {
    const r = createRng(seed * 7919);
    setRows(
      Array.from({ length: nextInt(r, 4, 6) }, (_, i) =>
        row(
          `P${i + 1}`,
          i ? nextInt(r, 0, 12) : 0,
          nextInt(r, 0, 3)
            ? String(nextInt(r, 1, 12))
            : `${nextInt(r, 1, 5)} ${nextInt(r, 2, 8)} ${nextInt(r, 1, 5)}`,
          nextInt(r, 1, 9),
          nextInt(r, 0, 2),
        ),
      ),
    );
    setSeed(seed + 1);
    act('generate a workload', [{ op: 'COMPUTE', ms: 1 }]);
  };
  const load = (d: Record<string, unknown>) => {
    const s = saved.parse(d);
    setRows(s.rows);
    setScheduler(s.scheduler);
    setQuantum(s.quantum);
    setSwitchCost(s.switchCost);
  };

  return (
    <div className="app">
      <Tabs
        label="View"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'run', label: 'Schedule' },
          { value: 'compare', label: 'Compare policies' },
          { value: 'quantum', label: 'Quantum sweep' },
        ]}
      />
      <div className="page">
        <div className="toolbar">
          <Select
            label="Policy"
            value={scheduler}
            onChange={(v) => {
              setScheduler(v);
              act(`simulate ${v}`, [{ op: 'COMPUTE', ms: 2 }]);
            }}
            options={SCHEDULERS.map((s) => ({ value: s, label: POLICIES[s].name }))}
          />
          {POLICIES[scheduler].usesQuantum && (
            <NumberField label="Quantum (ms)" value={quantum} min={1} max={1000} onChange={setQuantum} />
          )}
          {scheduler === 'priority-aging' && (
            <NumberField label="Aging every (ms)" value={aging} min={1} max={1000} onChange={setAging} />
          )}
          {scheduler.startsWith('priority') && (
            <Select
              label="Wins"
              value={order}
              onChange={setOrder}
              options={[
                { value: 'lower', label: 'Lower number' },
                { value: 'higher', label: 'Higher number' },
              ]}
            />
          )}
          <NumberField
            label="Switch cost (ms)"
            value={switchCost}
            min={0}
            max={100}
            onChange={setSwitchCost}
          />
          <NumberField label="Cores" value={cores} min={1} max={4} onChange={setCores} />
        </div>
        <Panel
          title="Processes"
          actions={
            <>
              <select
                className="input"
                style={{ width: 'auto' }}
                aria-label="Load an example"
                value=""
                onChange={(e) => {
                  const p = PRESETS[e.target.value];
                  if (!p) return;
                  setRows(p.rows);
                  if (p.scheduler) setScheduler(p.scheduler);
                }}
              >
                <option value="">Load an example…</option>
                {Object.entries(PRESETS).map(([k, p]) => (
                  <option key={k} value={k}>
                    {p.label}
                  </option>
                ))}
              </select>
              <Button small onClick={randomise}>
                <Shuffle size={13} /> Random
              </Button>
              <Button
                small
                disabled={rows.length >= 20}
                onClick={() =>
                  setRows([...rows, row(`P${rows.length + 1}`, rows.at(-1)?.arrival ?? 0, '5', 1)])
                }
              >
                <Plus size={13} /> Add
              </Button>
            </>
          }
        >
          <div className="table-wrap">
            <table className="edit">
              <thead>
                <tr>
                  <th />
                  <th scope="col">Name</th>
                  <th scope="col">Arrival (ms)</th>
                  <th scope="col">Bursts: CPU, I/O, CPU…</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Queue class</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>
                      <i className="swatch" style={{ background: hue(i) }} />
                    </td>
                    <td>
                      <input
                        className="input"
                        aria-label={`Name of process ${i + 1}`}
                        value={r.name}
                        maxLength={12}
                        onChange={(e) => edit(i, { name: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        className="input num"
                        type="number"
                        min={0}
                        aria-label={`Arrival of ${r.name}`}
                        value={r.arrival}
                        onChange={(e) =>
                          edit(i, { arrival: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })
                        }
                      />
                    </td>
                    <td>
                      <input
                        className="input mono"
                        aria-label={`Bursts of ${r.name}`}
                        value={r.bursts}
                        onChange={(e) => edit(i, { bursts: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        className="input num"
                        type="number"
                        min={0}
                        max={99}
                        aria-label={`Priority of ${r.name}`}
                        value={r.priority}
                        onChange={(e) =>
                          edit(i, {
                            priority: Math.max(0, Math.min(99, Math.trunc(Number(e.target.value) || 0))),
                          })
                        }
                      />
                    </td>
                    <td>
                      <input
                        className="input num"
                        type="number"
                        min={0}
                        max={4}
                        aria-label={`Queue class of ${r.name}`}
                        value={r.queueClass}
                        onChange={(e) =>
                          edit(i, {
                            queueClass: Math.max(0, Math.min(4, Math.trunc(Number(e.target.value) || 0))),
                          })
                        }
                      />
                    </td>
                    <td>
                      <IconButton
                        label={`Remove ${r.name}`}
                        disabled={rows.length === 1}
                        onClick={() => setRows(rows.filter((_, k) => k !== i))}
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <SavedExperiments kind="cpu" data={{ rows, scheduler, quantum, switchCost }} onLoad={load} />
        </Panel>
        {run.error && <p className="note bad">{run.error}</p>}
        {run.result &&
          jobs &&
          (tab === 'run' ? (
            <Result r={run.result} />
          ) : tab === 'compare' ? (
            <Compare
              jobs={jobs}
              config={config}
              current={scheduler}
              pick={(s) => {
                setScheduler(s);
                setTab('run');
              }}
            />
          ) : (
            <Sweep jobs={jobs} switchCost={switchCost} cores={cores} />
          ))}
      </div>
    </div>
  );
}

type JobState = 'not arrived' | 'ready' | 'running' | 'waiting' | 'finished';

/** Rebuilds who was where at time t from the run's own log. */
export function statesAt(log: LogEvent[], names: Map<number, string>, t: number): Map<number, JobState> {
  const out = new Map<number, JobState>([...names.keys()].map((p) => [p, 'not arrived']));
  for (const e of log) {
    if (e.time > t) break;
    if (e.pid === undefined || !out.has(e.pid)) continue;
    if (e.type === 'PROCESS_READY' || e.type === 'PROCESS_PREEMPTED' || e.type === 'PROCESS_ADMITTED')
      out.set(e.pid, 'ready');
    else if (e.type === 'PROCESS_DISPATCHED') out.set(e.pid, 'running');
    else if (e.type === 'PROCESS_BLOCKED') out.set(e.pid, 'waiting');
    else if (e.type === 'PROCESS_TERMINATED') out.set(e.pid, 'finished');
  }
  return out;
}

export function Result({ r }: { r: CpuRunResult }) {
  const [bar, setBar] = useState<GanttSegment | null>(null);
  const end = r.system.elapsed;
  // Stop at every instant where something changed, rather than at every millisecond.
  const times = useMemo(
    () => [...new Set([0, ...r.log.map((e) => e.time), end])].filter((t) => t <= end).sort((a, b) => a - b),
    [r, end],
  );
  const s = useStepper(times.length, r);
  const t = times[s.index] ?? end;
  const names = useMemo(() => new Map(r.processes.map((p) => [p.pid, p.name])), [r]);
  const states = useMemo(() => statesAt(r.log, names, t), [r, names, t]);
  const complete = s.index === times.length - 1;
  const segments = complete
    ? r.gantt
    : r.gantt.filter((g) => g.start < t).map((g) => (g.end > t ? { ...g, end: t } : g));
  const markers = useMemo<GanttMarker[]>(
    () => [
      ...r.processes.map((p): GanttMarker => ({
        time: p.arrival,
        pid: p.pid,
        kind: 'arrival',
        label: `${p.name} arrives`,
      })),
      ...r.processes
        .filter((p) => p.completion !== null)
        .map((p): GanttMarker => ({
          time: p.completion!,
          pid: p.pid,
          kind: 'completion',
          label: `${p.name} finishes`,
        })),
      ...r.log
        .filter((e) => e.type === 'PROCESS_PREEMPTED')
        .map((e): GanttMarker => ({ time: e.time, pid: e.pid!, kind: 'preemption', label: e.message })),
    ],
    [r],
  );
  const decision = bar ? r.log.find((e) => e.seq === bar.decision) : undefined;
  const at = (st: JobState) =>
    [...states]
      .filter(([, v]) => v === st)
      .map(([p]) => names.get(p))
      .join(', ') || '–';
  return (
    <>
      <Panel title={`Gantt chart: ${POLICIES[r.config.scheduler].name}`}>
        <Gantt
          segments={segments}
          end={end}
          playhead={t}
          markers={markers}
          selected={bar}
          onSelect={setBar}
          name={`gantt-${r.config.scheduler}`}
          color={labColor}
        />
        <StepControls s={s} noun="Moment" extra={<span className="mono small">t = {t} ms</span>} />
        <dl className="pairs">
          <dt>Running</dt>
          <dd>{at('running')}</dd>
          <dt>Ready</dt>
          <dd>{at('ready')}</dd>
          <dt>Waiting for I/O</dt>
          <dd>{at('waiting')}</dd>
        </dl>
        {decision ? (
          <Why event={decision} config={r.config} />
        ) : (
          <Hint>
            Select a bar to see why that process was chosen, who else was eligible and what the policy
            compared.
          </Hint>
        )}
      </Panel>
      <Panel title="Results">
        <Stats
          items={[
            ['average waiting (ms)', num(r.system.avgWaiting)],
            ['average turnaround (ms)', num(r.system.avgTurnaround)],
            ['average response (ms)', num(r.system.avgResponse)],
            ['CPU utilisation', pct(r.system.utilization)],
            ['context switches', r.system.contextSwitches],
            ['throughput (per 100 ms)', num(r.system.throughput * 100)],
          ]}
        />
        <DataTable
          caption="Per-process results"
          columns={[
            {
              key: 'n',
              label: 'Process',
              cell: (p) => (
                <span className="row">
                  <i className="swatch" style={{ background: labColor(p.pid) }} /> {p.name}
                </span>
              ),
            },
            { key: 'a', label: 'Arrival', num: true, cell: (p) => p.arrival },
            { key: 'b', label: 'CPU burst', num: true, cell: (p) => p.burst },
            { key: 'c', label: 'Completion', num: true, cell: (p) => num(p.completion) },
            { key: 't', label: 'Turnaround', num: true, cell: (p) => num(p.turnaround) },
            { key: 'w', label: 'Waiting', num: true, cell: (p) => p.waiting },
            { key: 'i', label: 'I/O', num: true, cell: (p) => p.blocked },
            { key: 'r', label: 'Response', num: true, cell: (p) => num(p.response) },
          ]}
          rows={r.processes}
          rowKey={(p) => p.pid}
        />
        <pre className="formula">
          {r.processes
            .slice(0, 6)
            .map(
              (p) =>
                `${p.name}: turnaround = ${p.completion} − ${p.arrival} = ${p.turnaround};  waiting = ${p.turnaround} − ${p.burst}${p.blocked ? ` − ${p.blocked} (I/O)` : ''} = ${p.waiting}`,
            )
            .join('\n')}
        </pre>
        <details>
          <summary>Event timeline ({r.log.length})</summary>
          <div style={{ maxHeight: 300, overflow: 'auto' }}>
            <EventList events={r.log.filter((e) => e.time <= t).slice(-400)} config={r.config} />
          </div>
        </details>
      </Panel>
    </>
  );
}

function Compare({
  jobs,
  config,
  current,
  pick,
}: {
  jobs: JobSpec[];
  config: Parameters<typeof runCpuLab>[1];
  current: SchedulerId;
  pick: (s: SchedulerId) => void;
}) {
  const all = useMemo(
    () => SCHEDULERS.map((s) => ({ s, r: runCpuLab(jobs, { ...config, scheduler: s }) })),
    [jobs, config],
  );
  const best = (f: (r: CpuRunResult) => number | null) => Math.min(...all.map((x) => f(x.r) ?? Infinity));
  const cell = (f: (r: CpuRunResult) => number | null) => {
    const b = best(f);
    return ({ r }: (typeof all)[number]) =>
      f(r) !== null && Math.abs(f(r)! - b) < 1e-9 ? <strong className="best">{num(f(r))}</strong> : num(f(r));
  };
  return (
    <Panel title="Every policy on this workload">
      <DataTable
        caption="Policy comparison"
        columns={[
          { key: 'p', label: 'Policy', cell: ({ s }) => <strong>{POLICIES[s].name}</strong> },
          { key: 'w', label: 'Avg waiting', num: true, cell: cell((r) => r.system.avgWaiting) },
          { key: 't', label: 'Avg turnaround', num: true, cell: cell((r) => r.system.avgTurnaround) },
          { key: 'r', label: 'Avg response', num: true, cell: cell((r) => r.system.avgResponse) },
          { key: 'm', label: 'Longest wait', num: true, cell: cell((r) => r.system.maxWaiting) },
          { key: 'c', label: 'Switches', num: true, cell: cell((r) => r.system.contextSwitches) },
          {
            key: 'g',
            label: 'Schedule',
            cell: ({ r }) => (
              <div style={{ width: 260 }}>
                <Gantt compact segments={r.gantt} end={r.system.elapsed} color={labColor} />
              </div>
            ),
          },
        ]}
        rows={all}
        rowKey={(x) => x.s}
        selected={current}
        onSelect={(x) => pick(x.s)}
      />
      <Hint>
        The lowest value in each column is marked. No column has the same winner for every workload: change
        the processes and look again. Select a row to open that schedule.
      </Hint>
    </Panel>
  );
}

function Sweep({ jobs, switchCost, cores }: { jobs: JobSpec[]; switchCost: number; cores: number }) {
  const longest = Math.max(...jobs.flatMap((j) => j.bursts.filter((_, i) => i % 2 === 0)));
  const max = Math.min(60, Math.max(8, longest + 2));
  const data = useMemo(
    () =>
      Array.from(
        { length: max },
        (_, i) =>
          runCpuLab(jobs, { scheduler: 'rr', quantum: i + 1, contextSwitchCost: switchCost, cores }).system,
      ),
    [jobs, max, switchCost, cores],
  );
  const x = data.map((_, i) => i + 1);
  return (
    <Panel title="Round Robin with every quantum">
      <LineChart
        title="Average times (ms)"
        x={x}
        xLabel="ms quantum"
        height={210}
        series={[
          { name: 'waiting', color: 'var(--c1)', values: data.map((d) => d.avgWaiting) },
          { name: 'turnaround', color: 'var(--c3)', values: data.map((d) => d.avgTurnaround) },
          { name: 'response', color: 'var(--c2)', values: data.map((d) => d.avgResponse) },
        ]}
      />
      <LineChart
        title="Context switches"
        x={x}
        xLabel="ms quantum"
        step
        series={[{ name: 'switches', color: 'var(--c7)', values: data.map((d) => d.contextSwitches) }]}
      />
      <Hint>
        Once the quantum exceeds the longest burst ({longest} ms), Round Robin is First-Come, First-Served.
        Turnaround does not improve steadily on the way there. Raise the switch cost to see what small quanta
        really cost.
      </Hint>
    </Panel>
  );
}
