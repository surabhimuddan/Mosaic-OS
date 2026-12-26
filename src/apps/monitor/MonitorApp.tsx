import { useMemo, useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import type { KernelView } from '../../kernel/debugging/View';
import type {
  GanttSegment,
  MetricsSample,
} from '../../kernel/metrics/Timeline';
import { seek, useHistory, useKernel, useView } from '../../stores/kernel';
import { Panel, Segmented, Stats } from '../../ui/controls';
import { LineChart } from '../../ui/charts';
import { num, pct } from '../../ui/format';
import { useWidth } from '../../ui/useSize';

const SPANS = { '60': '1.2 s', '200': '4 s', '600': '12 s' } as const;

export default function MonitorApp(_props: AppProps) {
  const view = useView();
  const { samples, gantt } = useHistory();
  const hostLoad = useKernel((s) => s.hostLoad);
  const [span, setSpan] = useState<keyof typeof SPANS>('200');
  const recent = useMemo(() => samples.slice(-Number(span)), [samples, span]);
  if (!view) return null;
  if (recent.length < 2)
    return (
      <div className="empty">
        Collecting the first samples. They arrive every{' '}
        {view.config.sampleInterval} virtual ms while the simulation runs.
      </div>
    );

  const x = recent.map((s) => s.time);
  // counters only grow, so chart the difference
  const delta = (f: (s: MetricsSample) => number) =>
    recent.map((s, i) => (i ? Math.max(0, f(s) - f(recent[i - 1])) : 0));
  const interval = view.config.sampleInterval;
  const pick = (i: number) => void seek(recent[i].step);
  const { counters: c, system } = view;
  const common = { x, onPick: pick };
  return (
    <div className="page">
      <div className="toolbar spread">
        <p className="muted small grow">
          Everything here is measured on the simulated machine, in virtual time.
          Click a chart to travel to that moment.
        </p>
        <Segmented
          label="Time span"
          value={span}
          onChange={setSpan}
          options={Object.entries(SPANS).map(([value, label]) => ({
            value: value as keyof typeof SPANS,
            label: `last ${label}`,
          }))}
        />
      </div>
      <Stats
        items={[
          ['CPU busy since boot', pct(system.utilization)],
          ['switching overhead', pct(system.overhead)],
          [
            'page fault rate',
            c.memoryRefs ? pct(c.pageFaults / c.memoryRefs) : '–',
          ],
          [
            'TLB hit rate',
            c.tlbHits + c.tlbMisses
              ? pct(c.tlbHits / (c.tlbHits + c.tlbMisses))
              : '–',
          ],
          ['context switches', c.contextSwitches],
          ['system calls', c.syscalls],
        ]}
      />
      <div className="cols wide">
        <Panel title="Processor">
          <LineChart
            {...common}
            title="CPU utilisation"
            max={1}
            format={(v) => pct(v, 0)}
            area
            series={[
              {
                name: 'user and kernel work',
                color: 'var(--c1)',
                values: recent.map((s) => s.cpu),
              },
              {
                name: 'context switching',
                color: 'var(--c2)',
                values: recent.map((s) => s.switching),
              },
            ]}
          />
          <LineChart
            {...common}
            title="Context switches per sample"
            step
            series={[
              {
                name: 'switches',
                color: 'var(--c2)',
                values: delta((s) => s.contextSwitches),
              },
            ]}
            height={100}
          />
        </Panel>
        <Panel title="Processes">
          <LineChart
            {...common}
            title="Threads by state"
            step
            series={[
              {
                name: 'running',
                color: 'var(--c3)',
                values: recent.map((s) => s.running),
              },
              {
                name: 'ready',
                color: 'var(--c1)',
                values: recent.map((s) => s.ready),
              },
              {
                name: 'waiting',
                color: 'var(--c4)',
                values: recent.map((s) => s.waiting),
              },
            ]}
          />
          <LineChart
            {...common}
            title="Ready queue length"
            step
            series={[
              {
                name: 'ready',
                color: 'var(--c1)',
                values: recent.map((s) => s.ready),
              },
            ]}
            height={100}
          />
        </Panel>
        <Panel title="Memory">
          <LineChart
            {...common}
            title={`Frames in use, of ${view.config.frames}`}
            step
            max={view.config.frames}
            series={[
              {
                name: 'frames',
                color: 'var(--c7)',
                values: recent.map(
                  (s) => s.framesUsed + view.config.kernelFrames,
                ),
              },
            ]}
          />
          <LineChart
            {...common}
            title="Page faults per sample"
            step
            series={[
              {
                name: 'faults',
                color: 'var(--c5)',
                values: delta((s) => s.pageFaults),
              },
            ]}
            height={100}
          />
        </Panel>
        <Panel title="Disk">
          <LineChart
            {...common}
            title="Disk busy"
            max={1}
            format={(v) => pct(v, 0)}
            area
            series={[
              {
                name: 'busy',
                color: 'var(--c4)',
                values: delta((s) => s.diskBusy).map((d) =>
                  Math.min(1, d / interval),
                ),
              },
            ]}
          />
          <LineChart
            {...common}
            title="Outstanding requests"
            step
            series={[
              {
                name: 'requests',
                color: 'var(--c4)',
                values: recent.map((s) => s.diskQueue),
              },
            ]}
            height={100}
          />
        </Panel>
      </div>
      <Panel title="Who used the CPU">
        <Heat view={view} gantt={gantt} from={x[0]} to={view.now} />
      </Panel>
      <Panel title="Your browser, not the simulation">
        <p className="muted">
          The kernel worker is using about{' '}
          <span className="mono">{pct(hostLoad)}</span> of one real processor
          core to simulate this machine. That number describes this web page and
          has nothing to do with the simulated CPU above.
        </p>
      </Panel>
    </div>
  );
}

const BUCKETS = 48;

function Heat({
  view,
  gantt,
  from,
  to,
}: {
  view: KernelView;
  gantt: GanttSegment[];
  from: number;
  to: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const step = Math.max(1, (to - from) / BUCKETS);
  const { rows, busy } = useMemo(() => {
    const m = new Map<number, { name: string; cells: number[] }>();
    const all = new Array<number>(BUCKETS).fill(0);
    for (const g of gantt) {
      if (g.kind !== 'run' || g.end <= from || g.pid === null) continue;
      let r = m.get(g.pid);
      if (!r)
        m.set(
          g.pid,
          (r = { name: g.name, cells: new Array<number>(BUCKETS).fill(0) }),
        );
      for (
        let b = Math.max(0, Math.floor((g.start - from) / step));
        b < BUCKETS && from + b * step < g.end;
        b++
      ) {
        const t =
          Math.max(
            0,
            Math.min(g.end, from + (b + 1) * step) -
              Math.max(g.start, from + b * step),
          ) / step;
        r.cells[b] += t;
        all[b] += t;
      }
    }
    return { rows: [...m].sort(([a], [b]) => a - b), busy: all };
  }, [gantt, from, step]);
  const L = 110;
  const w = Math.max(4, (width - L) / BUCKETS);
  const lines = [
    ...rows.map(([pid, r]) => ({ label: `P${pid} ${r.name}`, cells: r.cells })),
    { label: 'all processes', cells: busy.map((b) => b / view.config.cores) },
  ];
  return (
    <div className="chart" ref={ref} style={{ overflowX: 'auto' }}>
      <svg
        width={L + w * BUCKETS}
        height={lines.length * 20 + 18}
        role="img"
        aria-label="CPU time per process over time"
      >
        {lines.map((r, i) => (
          <g key={r.label} transform={`translate(0,${i * 20})`}>
            <text className="label" y={14}>
              {r.label.slice(0, 16)}
            </text>
            {r.cells.map((v, b) => (
              <rect
                key={b}
                x={L + b * w}
                y={1}
                width={w - 1}
                height={17}
                fill="var(--c1)"
                fillOpacity={v ? 0.15 + 0.85 * Math.min(1, v) : 0.05}
              >
                <title>{`${r.label}, ${num(Math.round(from + b * step))} to ${num(Math.round(from + (b + 1) * step))} ms: ${pct(v, 0)}`}</title>
              </rect>
            ))}
          </g>
        ))}
        <text x={L} y={lines.length * 20 + 13}>
          {Math.round(from)}
        </text>
        <text x={L + w * BUCKETS} y={lines.length * 20 + 13} textAnchor="end">
          {Math.round(to)} ms
        </text>
      </svg>
    </div>
  );
}
