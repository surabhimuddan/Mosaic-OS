import { useMemo, useState } from 'react';
import { z } from 'zod';
import {
  analyzeGraph,
  detectDeadlock,
  graphToMatrices,
  recoverByTermination,
  type RagEdge,
  type ResourceGraph,
} from '../../kernel/deadlock/Detection';
import { notify } from '../../stores/ui';
import { Hint } from '../../ui/Hint';
import { Matrix } from '../../ui/Matrix';
import { SavedExperiments } from '../../ui/SavedExperiments';
import {
  Button,
  NumberField,
  Panel,
  Segmented,
  Select,
} from '../../ui/controls';
import { hue } from '../../ui/format';
import { StepControls, useStepper } from '../../ui/stepper';

const a = (process: number, resource: number): RagEdge => ({
  kind: 'assignment',
  process,
  resource,
});
const r = (process: number, resource: number): RagEdge => ({
  kind: 'request',
  process,
  resource,
});

const EXAMPLES: Record<string, { label: string; g: ResourceGraph }> = {
  deadlock: {
    label: 'Cycle with deadlock',
    g: {
      processes: 3,
      instances: [1, 1, 1],
      edges: [a(0, 0), r(0, 1), a(1, 1), r(1, 2), a(2, 2), r(2, 0)],
    },
  },
  cycle: {
    label: 'Cycle without deadlock',
    g: {
      processes: 4,
      instances: [2, 2],
      edges: [a(0, 1), r(0, 0), a(1, 0), a(2, 0), r(2, 1), a(3, 1)],
    },
  },
  safe: {
    label: 'No cycle',
    g: {
      processes: 3,
      instances: [1, 2, 1],
      edges: [a(0, 0), r(1, 0), a(1, 1), a(2, 1), r(2, 2)],
    },
  },
};
const graphSchema = z
  .object({
    processes: z.number().int().min(1).max(6),
    instances: z.array(z.number().int().min(1).max(4)).min(1).max(5),
    edges: z
      .array(
        z.object({
          kind: z.enum(['assignment', 'request']),
          process: z.number().int().min(0).max(5),
          resource: z.number().int().min(0).max(4),
        }),
      )
      .max(80),
  })
  .refine((g) =>
    g.edges.every(
      (e) => e.process < g.processes && e.resource < g.instances.length,
    ),
  );

export function GraphLab() {
  const [g, setG] = useState<ResourceGraph>(EXAMPLES.deadlock.g);
  const [mode, setMode] = useState<RagEdge['kind']>('request');
  const [p, setP] = useState('0');
  const [res, setRes] = useState('0');
  const result = useMemo(() => {
    const d = graphToMatrices(g);
    return {
      d,
      a: analyzeGraph(g),
      run: detectDeadlock(d),
      rec: recoverByTermination(d),
    };
  }, [g]);
  const s = useStepper(result.run.steps.length + 1, result);
  const shown = result.run.steps.slice(0, s.index);
  const change = (next: ResourceGraph) => {
    try {
      graphToMatrices(next);
      setG(next);
    } catch (e) {
      notify('Not possible', (e as Error).message, 'warn');
    }
  };
  const P = Array.from({ length: g.processes }, (_, i) => `P${i}`);
  const R = g.instances.map((_, i) => `R${i}`);
  const cyc = result.a.cycle ?? [];
  const conditions: [string, boolean, string][] = [
    [
      'Mutual exclusion',
      true,
      'Every instance here is used by one process at a time.',
    ],
    [
      'Hold and wait',
      P.some(
        (_, i) =>
          g.edges.some((e) => e.process === i && e.kind === 'assignment') &&
          g.edges.some((e) => e.process === i && e.kind === 'request'),
      ),
      'Some process holds one resource and requests another.',
    ],
    [
      'No preemption',
      true,
      'A resource returns only when its holder releases it.',
    ],
    ['Circular wait', cyc.length > 0, 'The graph contains a cycle.'],
  ];
  return (
    <>
      <div className="row">
        {Object.entries(EXAMPLES).map(([k, x]) => (
          <Button key={k} small onClick={() => setG(x.g)}>
            {x.label}
          </Button>
        ))}
      </div>
      <div className="cols wide">
        <Panel title="Resource allocation graph">
          <Graph
            g={g}
            cycle={cyc}
            dead={result.a.deadlocked}
            onRemove={(i) =>
              change({ ...g, edges: g.edges.filter((_, k) => k !== i) })
            }
          />
          <p
            className={`note ${result.a.deadlocked.length ? 'bad' : cyc.length ? 'warn' : 'good'}`}
          >
            {result.a.verdict}
            {cyc.length > 0 && (
              <span className="mono"> {[...cyc, cyc[0]].join(' → ')}</span>
            )}
          </p>
        </Panel>
        <Panel title="Edit">
          <div className="toolbar">
            <NumberField
              label="Processes"
              value={g.processes}
              min={1}
              max={6}
              onChange={(n) =>
                change({
                  ...g,
                  processes: n,
                  edges: g.edges.filter((e) => e.process < n),
                })
              }
            />
            <NumberField
              label="Resource types"
              value={g.instances.length}
              min={1}
              max={5}
              onChange={(n) =>
                change({
                  ...g,
                  instances: Array.from(
                    { length: n },
                    (_, i) => g.instances[i] ?? 1,
                  ),
                  edges: g.edges.filter((e) => e.resource < n),
                })
              }
            />
          </div>
          <div className="toolbar">
            {g.instances.map((n, i) => (
              <NumberField
                key={i}
                label={`Instances of R${i}`}
                value={n}
                min={1}
                max={4}
                onChange={(v) =>
                  change({
                    ...g,
                    instances: g.instances.map((x, k) => (k === i ? v : x)),
                  })
                }
              />
            ))}
          </div>
          <div className="toolbar">
            <Segmented
              label="Edge"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'request', label: 'P requests R' },
                { value: 'assignment', label: 'R is held by P' },
              ]}
            />
            <Select
              label="Process"
              value={Number(p) < g.processes ? p : '0'}
              onChange={setP}
              options={P.map((label, i) => ({ value: String(i), label }))}
            />
            <Select
              label="Resource"
              value={Number(res) < R.length ? res : '0'}
              onChange={setRes}
              options={R.map((label, i) => ({ value: String(i), label }))}
            />
            <Button
              kind="primary"
              onClick={() =>
                change({
                  ...g,
                  edges: [
                    ...g.edges,
                    {
                      kind: mode,
                      process: Math.min(Number(p), g.processes - 1),
                      resource: Math.min(Number(res), R.length - 1),
                    },
                  ],
                })
              }
            >
              Add edge
            </Button>
            <Button onClick={() => setG({ ...g, edges: [] })}>
              Remove all edges
            </Button>
          </div>
          <p className="small muted">
            Select an edge in the drawing or in this list to remove it.
          </p>
          <div className="row">
            {g.edges.map((e, i) => (
              <Button
                key={i}
                small
                onClick={() =>
                  change({ ...g, edges: g.edges.filter((_, k) => k !== i) })
                }
                title="Remove this edge"
              >
                {e.kind === 'request'
                  ? `P${e.process} → R${e.resource}`
                  : `R${e.resource} → P${e.process}`}{' '}
                ×
              </Button>
            ))}
          </div>
          <SavedExperiments
            kind="graph"
            data={{ ...g }}
            onLoad={(d) => {
              const next = graphSchema.parse(d);
              graphToMatrices(next);
              setG(next);
            }}
          />
        </Panel>
      </div>
      <Panel title="Detection algorithm">
        <div className="row top" style={{ gap: 18 }}>
          <Matrix
            title="Allocation"
            rows={P}
            cols={R}
            value={result.d.allocation}
            highlight={(i) =>
              shown.some((x) => x.process === i)
                ? 'good'
                : s.index === result.run.steps.length &&
                    result.a.deadlocked.includes(i)
                  ? 'bad'
                  : undefined
            }
          />
          <Matrix title="Request" rows={P} cols={R} value={result.d.request} />
          <Matrix
            title="Work"
            rows={['']}
            cols={R}
            value={[shown.at(-1)?.workAfter ?? result.d.available]}
          />
        </div>
        <StepControls s={s} noun="Step" />
        <p>
          {s.index === 0
            ? 'Work starts as the available instances.'
            : `P${shown.at(-1)!.process}: ${shown.at(-1)!.reason}. Work = (${shown.at(-1)!.workAfter.join(', ')}).`}
        </p>
        {s.index === result.run.steps.length && (
          <p className={`note ${result.a.deadlocked.length ? 'bad' : 'good'}`}>
            {result.a.deadlocked.length
              ? `${result.a.deadlocked.map((i) => `P${i}`).join(', ')} remain and none of their requests can be met.`
              : 'Every process can finish.'}
          </p>
        )}
      </Panel>
      <div className="cols">
        <Panel title="The four conditions">
          <ul className="plain">
            {conditions.map(([name, holds, why]) => (
              <li key={name} className="row">
                <span className={`tag ${holds ? 'warn' : 'good'}`}>
                  {holds ? 'holds' : 'absent'}
                </span>
                <span>
                  <strong>{name}.</strong> {holds ? why : 'Not the case here.'}
                </span>
              </li>
            ))}
          </ul>
          <Hint>
            All four are necessary. With several instances per resource type
            even all four together are not sufficient, as the second example
            shows.
          </Hint>
        </Panel>
        <Panel title="Recovery">
          {result.rec.victims.length ? (
            <>
              <p>
                Terminate{' '}
                {result.rec.victims.map((v) => `P${v}`).join(', then ')}. The
                victim is always the deadlocked process that holds the fewest
                instances; after each one, detection runs again.
              </p>
              <Button
                onClick={() => {
                  const v = result.rec.victims[0];
                  setG({ ...g, edges: g.edges.filter((e) => e.process !== v) });
                }}
              >
                Terminate P{result.rec.victims[0]}
              </Button>
            </>
          ) : (
            <p className="muted">There is nothing to recover from.</p>
          )}
        </Panel>
      </div>
    </>
  );
}

function Graph({
  g,
  cycle,
  dead,
  onRemove,
}: {
  g: ResourceGraph;
  cycle: string[];
  dead: number[];
  onRemove: (i: number) => void;
}) {
  const W = 480;
  const px = (i: number) => ((i + 0.5) * W) / g.processes;
  const rx = (i: number) => ((i + 0.5) * W) / g.instances.length;
  const PY = 48;
  const RY = 208;
  const hot = (e: RagEdge) => {
    const [from, to] =
      e.kind === 'request'
        ? [`P${e.process}`, `R${e.resource}`]
        : [`R${e.resource}`, `P${e.process}`];
    return cycle.some(
      (n, i) => n === from && cycle[(i + 1) % cycle.length] === to,
    );
  };
  const slots = new Map<number, number>();
  return (
    <svg
      viewBox={`0 0 ${W} 258`}
      className="rag"
      role="group"
      aria-label="Resource allocation graph"
    >
      <defs>
        {['n', 'h'].map((id) => (
          <marker
            key={id}
            id={`rag-${id}`}
            viewBox="0 0 8 8"
            refX={7}
            refY={4}
            markerWidth={7}
            markerHeight={7}
            orient="auto"
          >
            <path
              d="M0 0L8 4L0 8z"
              fill={id === 'h' ? 'var(--coral)' : 'var(--text-2)'}
            />
          </marker>
        ))}
      </defs>
      {g.instances.map((n, i) => (
        <g key={i} transform={`translate(${rx(i)},${RY})`}>
          <rect
            x={-34}
            y={-22}
            width={68}
            height={44}
            fill="var(--elevated)"
            stroke="var(--border-strong)"
            strokeWidth={2}
          />
          {Array.from({ length: n }, (_, k) => (
            <circle
              key={k}
              cx={(k - (n - 1) / 2) * 14}
              cy={-6}
              r={4}
              fill="var(--text-2)"
            />
          ))}
          <text textAnchor="middle" y={15} className="label">
            R{i}
          </text>
        </g>
      ))}
      {g.edges.map((e, i) => {
        const same = g.edges
          .slice(0, i)
          .filter(
            (x) => x.process === e.process && x.resource === e.resource,
          ).length;
        const x1 = px(e.process);
        let x2 = rx(e.resource);
        if (e.kind === 'assignment') {
          const k = slots.get(e.resource) ?? 0;
          slots.set(e.resource, k + 1);
          x2 += (k - (g.instances[e.resource] - 1) / 2) * 14;
        } else x2 += (same + 1) * 11 * (x1 < x2 ? -1 : 1);
        const h = hot(e);
        const top: [number, number] = [
          x1 + Math.max(-18, Math.min(18, (x2 - x1) * 0.13)),
          PY + (Math.abs(x2 - x1) > 100 ? 20 : 24),
        ];
        const bottom: [number, number] = [
          x2,
          e.kind === 'request' ? RY - 24 : RY - 11,
        ];
        const [from, to] = e.kind === 'request' ? [top, bottom] : [bottom, top];
        const label =
          e.kind === 'request'
            ? `P${e.process} requests R${e.resource}`
            : `R${e.resource} is held by P${e.process}`;
        return (
          <g
            key={i}
            className="edge"
            role="button"
            tabIndex={0}
            aria-label={`${label}. Activate to remove.`}
            onClick={() => onRemove(i)}
            onKeyDown={(ev) =>
              (ev.key === 'Enter' || ev.key === 'Delete') && onRemove(i)
            }
          >
            <line
              x1={from[0]}
              y1={from[1]}
              x2={to[0]}
              y2={to[1]}
              stroke="transparent"
              strokeWidth={14}
            />
            <line
              x1={from[0]}
              y1={from[1]}
              x2={to[0]}
              y2={to[1]}
              stroke={h ? 'var(--coral)' : 'var(--text-2)'}
              strokeWidth={h ? 3 : 1.8}
              strokeDasharray={e.kind === 'request' ? '6 4' : undefined}
              markerEnd={`url(#rag-${h ? 'h' : 'n'})`}
            />
            <title>{label}</title>
          </g>
        );
      })}
      {Array.from({ length: g.processes }, (_, i) => (
        <g key={i} transform={`translate(${px(i)},${PY})`}>
          <circle
            r={22}
            fill={`color-mix(in srgb, ${hue(i)} 30%, var(--window))`}
            stroke={dead.includes(i) ? 'var(--coral)' : hue(i)}
            strokeWidth={dead.includes(i) ? 4 : 2}
          />
          <text textAnchor="middle" y={5} className="label">
            P{i}
          </text>
          {dead.includes(i) && (
            <text textAnchor="middle" y={-28}>
              stuck
            </text>
          )}
        </g>
      ))}
      <text x={2} y={254}>
        solid: held, dashed: requested
      </text>
    </svg>
  );
}
