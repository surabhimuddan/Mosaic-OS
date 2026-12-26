import { Shuffle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { createRng, nextInt } from '../../kernel/core/RandomGenerator';
import {
  REPLACEMENT_POLICIES,
  type ReplacementId,
} from '../../kernel/core/SystemConfig';
import {
  DEFAULT_COSTS,
  findBelady,
  parseReferenceString,
  simulateReplacement,
  workingSetSizes,
  type Reference,
  type ReplacementResult,
} from '../../kernel/memory/PageReplacement';
import { Hint } from '../../ui/Hint';
import { SavedExperiments } from '../../ui/SavedExperiments';
import { Bars, Cell, LineChart } from '../../ui/charts';
import {
  Button,
  DataTable,
  NumberField,
  Panel,
  Select,
  Stats,
  TextField,
} from '../../ui/controls';
import { hue, num, pct } from '../../ui/format';
import { StepControls, useStepper } from '../../ui/stepper';

export const REPLACEMENT_NAMES: Record<ReplacementId, string> = {
  fifo: 'FIFO',
  lru: 'LRU',
  optimal: 'Optimal',
  'second-chance': 'Second chance',
  clock: 'Clock',
  lfu: 'LFU',
  random: 'Random',
};
const EXAMPLES: Record<string, string> = {
  'Textbook (20 references)': '7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1',
  'Belady’s anomaly': '1 2 3 4 1 2 5 1 2 3 4 5',
  'Loop slightly too large': '1 2 3 4 1 2 3 4 1 2 3 4',
  'Locality with writes': '1 2w 1 3 2 1w 4 5 4w 5 4 6 5 1 2 1w 2 3',
};
const savedSchema = z.object({
  text: z.string().max(4000),
  frames: z.number().int().min(1).max(20),
  policy: z.enum(REPLACEMENT_POLICIES),
});

export function Replacement() {
  const [text, setText] = useState(EXAMPLES['Textbook (20 references)']);
  const [frames, setFrames] = useState(3);
  const [policy, setPolicy] = useState<ReplacementId>('lru');
  const [seed, setSeed] = useState(1);
  const { refs, error } = useMemo((): {
    refs: Reference[] | null;
    error: string | null;
  } => {
    try {
      return { refs: parseReferenceString(text), error: null };
    } catch (e) {
      return { refs: null, error: (e as Error).message };
    }
  }, [text]);
  const run = useMemo(
    () => refs && simulateReplacement(refs, frames, policy),
    [refs, frames, policy],
  );
  const random = () => {
    const r = createRng(seed * 31);
    let base = nextInt(r, 0, 5);
    setText(
      Array.from({ length: 24 }, (_, i) => {
        if (i % 8 === 0) base = nextInt(r, 0, 6);
        return `${base + nextInt(r, 0, 3)}${nextInt(r, 0, 4) === 0 ? 'w' : ''}`;
      }).join(' '),
    );
    setSeed(seed + 1);
  };
  return (
    <div className="page">
      <div className="toolbar">
        <div className="grow" style={{ minWidth: 240 }}>
          <TextField
            mono
            label="Reference string (w marks a write)"
            value={text}
            onChange={setText}
            invalid={error !== null}
          />
        </div>
        <NumberField
          label="Frames"
          value={frames}
          min={1}
          max={20}
          onChange={setFrames}
        />
        <Select
          label="Policy"
          value={policy}
          onChange={setPolicy}
          options={REPLACEMENT_POLICIES.map((value) => ({
            value,
            label: REPLACEMENT_NAMES[value],
          }))}
        />
      </div>
      <div className="row">
        {Object.entries(EXAMPLES).map(([k, v]) => (
          <Button key={k} small pressed={text === v} onClick={() => setText(v)}>
            {k}
          </Button>
        ))}
        <Button small onClick={random}>
          <Shuffle size={13} /> Random with locality
        </Button>
      </div>
      {error && <p className="note bad">{error}</p>}
      {run && <Trace r={run} />}
      {refs && <CompareAll refs={refs} frames={frames} policy={policy} />}
      <SavedExperiments
        kind="pages"
        data={{ text, frames, policy }}
        onLoad={(d) => {
          const s = savedSchema.parse(d);
          setText(s.text);
          setFrames(s.frames);
          setPolicy(s.policy);
        }}
      />
    </div>
  );
}

export function Trace({ r }: { r: ReplacementResult }) {
  const s = useStepper(r.steps.length, r);
  const step = r.steps[s.index];
  if (!step) return null;
  const color = (p: number) => hue(p);
  return (
    <Panel title={`${REPLACEMENT_NAMES[r.policy]} with ${r.frameCount} frames`}>
      <Stats
        items={[
          ['faults so far', step.faults],
          ['hits so far', step.hits],
          ['hit ratio (all)', pct(r.hitRatio)],
          ['dirty write-backs', r.dirtyEvictions],
          [
            'estimated access time',
            `${num(r.accessCostNs / Math.max(1, r.references) / 1e6)} ms`,
          ],
        ]}
      />
      <StepControls s={s} noun="Reference" />
      <div
        className="table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Frame contents over time"
      >
        <table className="trace">
          <thead>
            <tr>
              <th scope="row">Reference</th>
              {r.steps.map((x, i) => (
                <th key={i} scope="col" className={i === s.index ? 'now' : ''}>
                  <button
                    type="button"
                    onClick={() => s.go(i)}
                    aria-label={`Reference ${i + 1}, page ${x.page}`}
                  >
                    {x.page}
                    {x.write && 'w'}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: r.frameCount }, (_, f) => (
              <tr key={f}>
                <th scope="row">Frame {f}</th>
                {r.steps.map((x, i) => {
                  const p = x.frames[f];
                  return (
                    <td
                      key={i}
                      className={i === s.index ? 'now' : ''}
                      style={{ opacity: i <= s.index ? 1 : 0.15 }}
                    >
                      {p === null ? (
                        ''
                      ) : (
                        <Cell
                          size={26}
                          color={color(p)}
                          state={x.frame === f && !x.hit ? 'on' : undefined}
                          title={`Page ${p}${x.dirty[f] ? ', modified' : ''}`}
                        >
                          {p}
                          {x.dirty[f] ? '*' : ''}
                        </Cell>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <th scope="row">Result</th>
              {r.steps.map((x, i) => (
                <td
                  key={i}
                  className={i === s.index ? 'now' : ''}
                  style={{ opacity: i <= s.index ? 1 : 0.15 }}
                >
                  <span className={`tag ${x.hit ? 'good' : 'bad'}`}>
                    {x.hit ? 'hit' : 'F'}
                  </span>
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Evicted</th>
              {r.steps.map((x, i) => (
                <td
                  key={i}
                  className="mono"
                  style={{ opacity: i <= s.index ? 1 : 0.15 }}
                >
                  {x.victim ?? ''}
                  {x.writeBack && '*'}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className={`note ${step.hit ? 'good' : 'warn'}`}>{step.explanation}</p>
      {step.scores.length > 0 && (
        <DataTable
          caption="What the policy compared"
          columns={[
            { key: 'f', label: 'Frame', num: true, cell: (c) => c.frame },
            { key: 'p', label: 'Page', num: true, cell: (c) => c.page },
            {
              key: 's',
              label: 'Score',
              num: true,
              cell: (c) =>
                c.score === null ? '–' : c.score === Infinity ? '∞' : c.score,
            },
            { key: 'n', label: 'Meaning', cell: (c) => c.note ?? '' },
            {
              key: 'v',
              label: '',
              cell: (c) =>
                c.frame === step.frame && !step.hit ? (
                  <span className="tag bad">victim</span>
                ) : (
                  ''
                ),
            },
          ]}
          rows={step.scores}
          rowKey={(c) => c.frame}
        />
      )}
      <p className="small muted">
        An asterisk marks a modified page, or an eviction that needed a
        write-back. The access time assumes {DEFAULT_COSTS.memoryNs} ns per
        memory access and {DEFAULT_COSTS.faultNs / 1e6} ms per fault or
        write-back.
      </p>
    </Panel>
  );
}

function CompareAll({
  refs,
  frames,
  policy,
}: {
  refs: Reference[];
  frames: number;
  policy: ReplacementId;
}) {
  const all = useMemo(
    () =>
      REPLACEMENT_POLICIES.map((p) => ({
        p,
        r: simulateReplacement(refs, frames, p),
      })),
    [refs, frames],
  );
  const distinct = new Set(refs.map((r) => r.page)).size;
  const max = Math.min(12, Math.max(6, distinct + 1));
  const curve = useMemo(() => {
    const x = Array.from({ length: max }, (_, i) => i + 1);
    const of = (p: ReplacementId) =>
      x.map((n) => simulateReplacement(refs, n, p).faults);
    return { x, fifo: of('fifo'), lru: of('lru'), optimal: of('optimal') };
  }, [refs, max]);
  const belady = useMemo(() => {
    const { curve: c, anomalies } = findBelady(refs, max, policy);
    const n = anomalies[0];
    return n === undefined
      ? null
      : { frames: n, more: c[n - 1].faults, fewer: c[n - 2].faults };
  }, [refs, max, policy]);
  const window = 5;
  const ws = useMemo(() => workingSetSizes(refs, window), [refs]);
  return (
    <div className="cols wide">
      <Panel title="All policies, same input">
        <Bars
          title="Page faults"
          best="min"
          items={all.map(({ p, r }) => ({
            label: REPLACEMENT_NAMES[p],
            value: r.faults,
            color: p === policy ? 'var(--c1)' : 'var(--c0)',
            note: `${r.dirtyEvictions} dirty write-backs`,
          }))}
        />
        <Hint>
          Optimal needs to know the future, so no real kernel can use it. It
          shows how far the others are from the best possible.
        </Hint>
      </Panel>
      <Panel title="More frames, fewer faults?">
        <LineChart
          title="Faults by number of frames"
          x={curve.x}
          xLabel="frames"
          height={170}
          series={[
            { name: 'FIFO', color: 'var(--c2)', values: curve.fifo },
            { name: 'LRU', color: 'var(--c1)', values: curve.lru },
            {
              name: 'Optimal',
              color: 'var(--c3)',
              values: curve.optimal,
              dashed: true,
            },
          ]}
        />
        {belady ? (
          <p className="note warn">
            <strong>Belady’s anomaly.</strong> With {REPLACEMENT_NAMES[policy]},
            going from {belady.frames - 1} to {belady.frames} frames raises the
            faults from {belady.fewer} to {belady.more}.
          </p>
        ) : (
          <p className="small muted">
            {REPLACEMENT_NAMES[policy]} never gets worse with more frames on
            this string.
          </p>
        )}
      </Panel>
      <Panel title={`Working set, window of ${window} references`}>
        <LineChart
          title="Distinct pages in the window"
          x={ws.map((_, i) => i + 1)}
          xLabel="reference"
          step
          series={[{ name: 'pages', color: 'var(--c7)', values: ws }]}
        />
        <Hint>
          When a process has fewer frames than its working set, it faults
          continuously. Many such processes together cause thrashing.
        </Hint>
      </Panel>
    </div>
  );
}
