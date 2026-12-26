import { Check as Tick } from 'lucide-react';
import { useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import {
  CHALLENGES,
  type Challenge,
  type Outcome,
  type Values,
} from '../../features/challenges/challenges';
import { record, useProgress } from '../../stores/progress';
import {
  Button,
  DataTable,
  NumberField,
  Panel,
  Select,
  TextField,
} from '../../ui/controls';

const LEVEL = ['', 'warm-up', 'solid', 'hard'];

export default function ChallengesApp({ params, act }: AppProps) {
  const [id, setId] = useState(params.challenge ?? CHALLENGES[0].id);
  const progress = useProgress();
  const c = CHALLENGES.find((x) => x.id === id) ?? CHALLENGES[0];
  const done = CHALLENGES.filter(
    (x) => progress[`challenge:${x.id}`]?.done,
  ).length;
  return (
    <div className="sidebar-app">
      <nav aria-label="Challenges">
        <p className="small muted">
          {done} of {CHALLENGES.length} solved
        </p>
        {CHALLENGES.map((x) => (
          <button
            key={x.id}
            type="button"
            aria-current={x === c ? 'page' : undefined}
            onClick={() => setId(x.id)}
          >
            <span>{x.title}</span>
            <small>
              {progress[`challenge:${x.id}`]?.done ? (
                <Tick size={14} aria-label="solved" />
              ) : (
                x.area
              )}
            </small>
          </button>
        ))}
      </nav>
      <div className="page">
        <Detail
          key={c.id}
          c={c}
          onRun={() => act(`try ${c.id}`, [{ op: 'COMPUTE', ms: 2 }])}
        />
      </div>
    </div>
  );
}

function Detail({ c, onRun }: { c: Challenge; onRun: () => void }) {
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(c.controls.map((x) => [x.key, x.initial])),
  );
  const [out, setOut] = useState<Outcome | { error: string } | null>(null);
  const [hints, setHints] = useState(0);
  const solved = useProgress((p) => p[`challenge:${c.id}`]?.done ?? false);
  const [gaveUp, setGaveUp] = useState(false);
  const set = (k: string, v: string | number) => {
    setValues({ ...values, [k]: v });
    setOut(null);
  };
  const run = () => {
    onRun();
    try {
      const o = c.evaluate(values);
      setOut(o);
      record(`challenge:${c.id}`, {
        correct: o.passed,
        done: o.passed ? true : undefined,
      });
    } catch (e) {
      setOut({ error: (e as Error).message });
    }
  };
  const passed = out && 'passed' in out && out.passed;
  return (
    <>
      <Panel
        title={c.title}
        actions={
          <span className="tag">{`${c.area}, ${LEVEL[c.difficulty]}`}</span>
        }
      >
        <p>{c.scenario}</p>
        {c.given && (
          <DataTable
            columns={c.given.head.map((h, i) => ({
              key: h,
              label: h,
              cell: (r: (string | number)[]) => r[i],
            }))}
            rows={c.given.rows}
          />
        )}
        <p>
          <strong>Goal.</strong> {c.objective}
        </p>
        <ul className="ticks">
          {c.constraints.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </Panel>
      <Panel title="Your configuration">
        <form
          className="stack tight"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <div className="toolbar">
            {c.controls.map((x) =>
              x.type === 'select' ? (
                <Select
                  key={x.key}
                  label={x.label}
                  value={String(values[x.key])}
                  onChange={(v) => set(x.key, v)}
                  options={x.options}
                />
              ) : x.type === 'int' ? (
                <NumberField
                  key={x.key}
                  label={x.label}
                  value={Number(values[x.key])}
                  min={x.min}
                  max={x.max}
                  onChange={(v) => set(x.key, v)}
                />
              ) : (
                <div key={x.key} className="grow" style={{ minWidth: 220 }}>
                  <TextField
                    mono
                    label={x.label}
                    placeholder={x.placeholder}
                    value={String(values[x.key])}
                    onChange={(v) => set(x.key, v)}
                  />
                </div>
              ),
            )}
            <Button kind="primary" type="submit">
              Run it
            </Button>
          </div>
        </form>
        <div aria-live="polite" className="stack tight">
          {out && 'error' in out && <p className="note bad">{out.error}</p>}
          {out && 'passed' in out && (
            <>
              <DataTable
                columns={[
                  { key: 'l', label: 'Measured', cell: (m) => m.label },
                  { key: 'v', label: 'Value', num: true, cell: (m) => m.value },
                  {
                    key: 't',
                    label: 'Target',
                    num: true,
                    cell: (m) => m.target,
                  },
                  {
                    key: 'o',
                    label: '',
                    cell: (m) => (
                      <span className={`tag ${m.ok ? 'good' : 'bad'}`}>
                        {m.ok ? 'met' : 'missed'}
                      </span>
                    ),
                  },
                ]}
                rows={out.metrics}
              />
              {out.note && <p className="muted">{out.note}</p>}
              <p className={`note ${out.passed ? 'good' : 'warn'}`}>
                {out.passed
                  ? 'Solved. The engine confirms every target.'
                  : 'Not there yet.'}
              </p>
            </>
          )}
        </div>
        {c.hints.slice(0, hints).map((h, i) => (
          <p key={i} className="note">
            <strong>Hint {i + 1}.</strong> {h}
          </p>
        ))}
        <div className="row">
          <Button
            disabled={hints >= c.hints.length}
            onClick={() => setHints(hints + 1)}
          >
            Hint ({c.hints.length - hints} left)
          </Button>
          {!passed && !solved && !gaveUp && (
            <Button onClick={() => setGaveUp(true)}>
              Show the explanation
            </Button>
          )}
        </div>
      </Panel>
      {(passed || solved || gaveUp) && (
        <Panel title="Why it works">
          <p>{c.explanation}</p>
        </Panel>
      )}
    </>
  );
}
