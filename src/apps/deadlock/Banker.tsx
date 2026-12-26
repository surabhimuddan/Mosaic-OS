import { useMemo, useState } from 'react';
import { z } from 'zod';
import {
  checkSafety,
  computeNeed,
  requestResources,
  safeSequences,
  validateSequence,
  type BankerState,
  type RequestVerdict,
} from '../../kernel/deadlock/BankersAlgorithm';
import { Hint } from '../../ui/Hint';
import { Matrix } from '../../ui/Matrix';
import { SavedExperiments } from '../../ui/SavedExperiments';
import {
  Button,
  NumberField,
  Panel,
  Select,
  TextField,
} from '../../ui/controls';
import { plural } from '../../ui/format';
import { StepControls, useStepper } from '../../ui/stepper';

const EXAMPLES: Record<string, { label: string; s: BankerState }> = {
  classic: {
    label: 'Five processes, safe',
    s: {
      available: [3, 3, 2],
      allocation: [
        [0, 1, 0],
        [2, 0, 0],
        [3, 0, 2],
        [2, 1, 1],
        [0, 0, 2],
      ],
      max: [
        [7, 5, 3],
        [3, 2, 2],
        [9, 0, 2],
        [2, 2, 2],
        [4, 3, 3],
      ],
    },
  },
  unsafe: {
    label: 'Unsafe, not deadlocked',
    s: { available: [1], allocation: [[3], [2], [4]], max: [[8], [5], [9]] },
  },
  small: {
    label: 'Three processes',
    s: {
      available: [2, 1],
      allocation: [
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      max: [
        [3, 1],
        [2, 2],
        [2, 2],
      ],
    },
  },
};
const row = z.array(z.number().int().min(0).max(99)).min(1).max(5);
const bankerSchema = z.object({
  available: row,
  allocation: z.array(row).min(1).max(8),
  max: z.array(row).min(1).max(8),
});
const resize = <T,>(a: T[], n: number, fill: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => a[i] ?? fill(i));

export function Banker() {
  const [s, setS] = useState<BankerState>(EXAMPLES.classic.s);
  const n = s.allocation.length;
  const m = s.available.length;
  const P = Array.from({ length: n }, (_, i) => `P${i}`);
  const R = Array.from({ length: m }, (_, i) => `R${i}`);
  const run = useMemo(() => {
    try {
      return { safety: checkSafety(s), all: safeSequences(s, 60), error: null };
    } catch (e) {
      return { safety: null, all: null, error: (e as Error).message };
    }
  }, [s]);
  const st = useStepper((run.safety?.steps.length ?? 0) + 1, run);
  const steps = run.safety?.steps.slice(0, st.index) ?? [];
  const cur = steps.at(-1);
  const size = (np: number, nr: number) => {
    const back = s.available.map(
      (x, j) => x + s.allocation.slice(np).reduce((a, r) => a + r[j], 0),
    );
    setS({
      available: resize(back, nr, () => 1),
      allocation: resize(s.allocation, np, () => []).map((x) =>
        resize(x, nr, () => 0),
      ),
      max: resize(s.max, np, () => []).map((x) => resize(x, nr, () => 1)),
    });
  };
  return (
    <>
      <div className="toolbar">
        <NumberField
          label="Processes"
          value={n}
          min={1}
          max={8}
          onChange={(x) => size(x, m)}
        />
        <NumberField
          label="Resource types"
          value={m}
          min={1}
          max={5}
          onChange={(x) => size(n, x)}
        />
        <div className="row">
          {Object.entries(EXAMPLES).map(([k, x]) => (
            <Button key={k} onClick={() => setS(x.s)}>
              {x.label}
            </Button>
          ))}
        </div>
      </div>
      <Panel title="System state">
        <div className="row top" style={{ gap: 18 }}>
          <Matrix
            title="Allocation"
            rows={P}
            cols={R}
            value={s.allocation}
            onChange={(allocation) => setS({ ...s, allocation })}
          />
          <Matrix
            title="Max"
            rows={P}
            cols={R}
            value={s.max}
            onChange={(max) => setS({ ...s, max })}
          />
          <Matrix
            title="Need = Max − Allocation"
            rows={P}
            cols={R}
            value={computeNeed(s)}
            highlight={(i) =>
              cur?.process === i
                ? 'on'
                : steps.some((x) => x.process === i)
                  ? 'good'
                  : run.safety &&
                      st.index === st.count - 1 &&
                      run.safety.stuck.includes(i)
                    ? 'bad'
                    : undefined
            }
          />
          <Matrix
            title="Available"
            rows={['']}
            cols={R}
            value={[s.available]}
            onChange={([available]) => setS({ ...s, available })}
          />
        </div>
        {run.error && <p className="note bad">{run.error}</p>}
        <SavedExperiments
          kind="banker"
          data={{ ...s }}
          onLoad={(d) => {
            const b = bankerSchema.parse(d);
            checkSafety(b);
            setS(b);
          }}
        />
      </Panel>
      {run.safety && (
        <Panel title="Safety algorithm">
          <StepControls s={st} noun="Step" />
          <p>
            {cur ? (
              <>
                P{cur.process} needs{' '}
                <span className="mono">({cur.need.join(', ')})</span>, which
                fits in Work{' '}
                <span className="mono">({cur.workBefore.join(', ')})</span>. It
                can finish and return{' '}
                <span className="mono">({cur.released.join(', ')})</span>, so
                Work becomes{' '}
                <span className="mono">({cur.workAfter.join(', ')})</span>.
                {cur.eligible.length > 1 &&
                  ` ${cur.eligible
                    .slice(1)
                    .map((p) => `P${p}`)
                    .join(' or ')} could have gone next instead.`}
              </>
            ) : (
              <>
                Work starts as Available:{' '}
                <span className="mono">({s.available.join(', ')})</span>.
              </>
            )}
          </p>
          {st.index === st.count - 1 && (
            <p className={`note ${run.safety.safe ? 'good' : 'warn'}`}>
              {run.safety.safe ? (
                <>
                  <strong>Safe.</strong>{' '}
                  {run.safety.sequence.map((p) => `P${p}`).join(' → ')} is one
                  safe sequence.{' '}
                  {run.all!.truncated
                    ? `There are more than ${run.all!.sequences.length}.`
                    : `There ${run.all!.sequences.length === 1 ? 'is' : 'are'} ${plural(run.all!.sequences.length, 'safe sequence')} in total.`}
                </>
              ) : (
                <>
                  <strong>Unsafe.</strong> No order is guaranteed to let{' '}
                  {run.safety.stuck.map((p) => `P${p}`).join(', ')} finish. This
                  is not a deadlock yet: it becomes one only if they really ask
                  for everything they declared.
                </>
              )}
            </p>
          )}
          {run.safety.safe && <Sequences s={s} all={run.all!.sequences} />}
        </Panel>
      )}
      {run.safety && (
        <Request key={`${n}-${m}`} s={s} P={P} R={R} onGrant={setS} />
      )}
      <Hint>
        The algorithm needs every process to declare its maximum in advance, and
        a fixed set of resources. That is why general-purpose systems rarely use
        it.
      </Hint>
    </>
  );
}

function Sequences({ s, all }: { s: BankerState; all: number[][] }) {
  const [text, setText] = useState('');
  // accepts P1 P3, 1,3 and P1 → P3
  const words = text.match(/[\p{L}\p{N}.]+/gu) ?? [];
  const odd = words.find((w) => !/^p?\d{1,3}$/i.test(w));
  const check = !words.length
    ? null
    : odd
      ? { valid: false, reason: `"${odd}" is not a process` }
      : validateSequence(
          s,
          words.map((w) => Number(w.replace(/^p/i, ''))),
        );
  return (
    <div className="cols">
      <div className="stack tight">
        <TextField
          mono
          label="Check your own sequence"
          placeholder="P1 P3 P4 P0 P2"
          value={text}
          onChange={setText}
          invalid={check?.valid === false}
        />
        {check && (
          <p className={`note ${check.valid ? 'good' : 'bad'}`}>
            {check.valid
              ? 'Valid. Any order in which each need can be met is a correct answer.'
              : `${check.reason}.`}
          </p>
        )}
      </div>
      <details>
        <summary>List the safe sequences found ({all.length})</summary>
        <ul
          className="plain mono small"
          style={{ maxHeight: 160, overflow: 'auto' }}
        >
          {all.map((q) => (
            <li key={q.join()}>{q.map((p) => `P${p}`).join(' → ')}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Request({
  s,
  P,
  R,
  onGrant,
}: {
  s: BankerState;
  P: string[];
  R: string[];
  onGrant: (s: BankerState) => void;
}) {
  const [p, setP] = useState('0');
  const [req, setReq] = useState(R.map(() => 0));
  const [out, setOut] = useState<{ s: BankerState; v: RequestVerdict } | null>(
    null,
  );
  const v = out?.s === s ? out.v : null;
  return (
    <Panel title="Resource request">
      <div className="toolbar">
        <Select
          label="Process"
          value={p}
          onChange={setP}
          options={P.map((label, i) => ({ value: String(i), label }))}
        />
        {R.map((r, i) => (
          <NumberField
            key={r}
            label={r}
            value={req[i]}
            min={0}
            max={99}
            onChange={(x) => {
              setReq(req.map((y, k) => (k === i ? x : y)));
              setOut(null);
            }}
          />
        ))}
        <Button
          kind="primary"
          onClick={() => setOut({ s, v: requestResources(s, Number(p), req) })}
        >
          Check request
        </Button>
        {v?.kind === 'granted' && (
          <Button onClick={() => onGrant(v.state)}>Grant it</Button>
        )}
      </div>
      {v && (
        <p
          className={`note ${v.kind === 'granted' ? 'good' : v.kind === 'exceeds-max' ? 'bad' : 'warn'}`}
        >
          <strong>
            {
              {
                granted: 'Granted.',
                unsafe: 'Refused, unsafe.',
                'must-wait': 'Must wait.',
                'exceeds-max': 'Error.',
              }[v.kind]
            }
          </strong>{' '}
          {v.message}
        </p>
      )}
    </Panel>
  );
}
