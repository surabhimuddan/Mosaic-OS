import { useMemo, useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import {
  TOPICS,
  generateProblem,
  type ExamProblem,
  type ExamVisual,
  type TopicId,
  type Verdict,
} from '../../features/exam/problems';
import { TOPIC_NOTES } from '../../features/exam/notes';
import { simulateDisk } from '../../kernel/io/DiskScheduler';
import { simulateReplacement } from '../../kernel/memory/PageReplacement';
import { runCpuLab } from '../../kernel/scheduling/CpuLab';
import { record, useProgress } from '../../stores/progress';
import { Gantt } from '../../ui/Gantt';
import { Button, DataTable, Panel, Segmented } from '../../ui/controls';
import { hue } from '../../ui/format';
import { Movement } from '../disk/DiskApp';
import { Trace } from '../memory/Replacement';

const IDS = Object.keys(TOPICS) as TopicId[];

export default function ExamApp({ params, act }: AppProps) {
  const [topic, setTopic] = useState<TopicId>(
    (params.topic as TopicId) ?? 'cpu',
  );
  const [mode, setMode] = useState<'learn' | 'practice'>('practice');
  const [seed, setSeed] = useState(
    () => 1 + Math.floor(Math.random() * 100000),
  );
  const progress = useProgress();
  const problem = useMemo(() => generateProblem(topic, seed), [topic, seed]);
  return (
    <div className="sidebar-app">
      <nav aria-label="Topics">
        {IDS.map((t) => {
          const p = progress[`exam:${t}`];
          return (
            <button
              key={t}
              type="button"
              aria-current={t === topic ? 'page' : undefined}
              onClick={() => setTopic(t)}
            >
              <span>{TOPICS[t]}</span>
              <small>{p?.attempts ? `${p.correct}/${p.attempts}` : ''}</small>
            </button>
          );
        })}
      </nav>
      <div className="page">
        <div className="toolbar spread">
          <Segmented
            label="Mode"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'learn', label: 'Learn' },
              { value: 'practice', label: 'Practice' },
            ]}
          />
          {mode === 'practice' && (
            <div className="row">
              <span className="muted small mono">problem {seed}</span>
              <Button
                onClick={() => {
                  setSeed(1 + ((seed * 7919 + 13) % 99991));
                  act('next exam problem', [{ op: 'COMPUTE', ms: 1 }]);
                }}
              >
                New problem
              </Button>
            </div>
          )}
        </div>
        {mode === 'learn' ? (
          <Learn topic={topic} onPractice={() => setMode('practice')} />
        ) : (
          <Practice key={`${topic}-${seed}`} problem={problem} />
        )}
        <p className="small muted">
          Every problem is generated from its number and answered by the
          simulation engine. These are original exercises in the style of
          university and GATE questions, not past papers.
        </p>
      </div>
    </div>
  );
}

function Learn({
  topic,
  onPractice,
}: {
  topic: TopicId;
  onPractice: () => void;
}) {
  const n = TOPIC_NOTES[topic];
  // seed 1 is always the worked example
  const example = useMemo(() => generateProblem(topic, 1), [topic]);
  const [shown, setShown] = useState(1);
  return (
    <>
      <Panel title={TOPICS[topic]}>
        <p>{n.idea}</p>
        <pre className="formula">{n.formulas.join('\n')}</pre>
        <h3>Method</h3>
        <ol className="numbered">
          {n.method.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ol>
      </Panel>
      <Panel title="Worked example">
        <Statement p={example} />
        <ol className="numbered">
          {example.solution.slice(0, shown).map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
        {shown < example.solution.length ? (
          <Button onClick={() => setShown(shown + 1)}>Next step</Button>
        ) : (
          <Visual v={example.visual} />
        )}
        <h3>Common mistakes</h3>
        <ul className="ticks">
          {example.mistakes.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        <div>
          <Button kind="primary" onClick={onPractice}>
            Practise this
          </Button>
        </div>
      </Panel>
    </>
  );
}

function Statement({ p }: { p: ExamProblem }) {
  return (
    <>
      {p.statement.map((s, i) => (
        <p key={i}>{s}</p>
      ))}
      {p.tables.map((t) => (
        <DataTable
          key={t.caption}
          caption={t.caption}
          columns={t.head.map((h, i) => ({
            key: h + i,
            label: h,
            cell: (r: (string | number)[]) => r[i],
          }))}
          rows={t.rows}
        />
      ))}
    </>
  );
}

function Practice({ problem }: { problem: ExamProblem }) {
  const [input, setInput] = useState<Record<string, string>>({});
  const [verdicts, setVerdicts] = useState<Record<string, Verdict> | null>(
    null,
  );
  const [hints, setHints] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [scored, setScored] = useState(false);
  const right =
    verdicts !== null && problem.fields.every((f) => verdicts[f.key].ok);
  const filled = problem.fields.every((f) => input[f.key]?.trim());
  const check = () => {
    const v = Object.fromEntries(
      problem.fields.map((f) => [
        f.key,
        problem.check(f.key, input[f.key] ?? ''),
      ]),
    );
    setVerdicts(v);
    // only the first try counts, and not after showing the solution
    if (!scored && !revealed) {
      record(`exam:${problem.topic}`, {
        correct: problem.fields.every((f) => v[f.key].ok),
      });
      setScored(true);
    }
  };
  return (
    <>
      <Panel title={problem.title}>
        <Statement p={problem} />
        <form
          className="stack tight"
          onSubmit={(e) => {
            e.preventDefault();
            check();
          }}
        >
          <div className="cols">
            {problem.fields.map((f) => {
              const v = verdicts?.[f.key];
              return (
                <label key={f.key} className="field">
                  <span>
                    {f.label}{' '}
                    {v && (
                      <strong className={v.ok ? 'best' : 'bad-text'}>
                        {v.ok ? 'correct' : 'not yet'}
                      </strong>
                    )}
                  </span>
                  <input
                    className="input mono"
                    value={input[f.key] ?? ''}
                    placeholder={f.placeholder}
                    autoComplete="off"
                    aria-invalid={v ? !v.ok : undefined}
                    onChange={(e) => {
                      setInput({ ...input, [f.key]: e.target.value });
                      setVerdicts(null);
                    }}
                  />
                  {v && !v.ok && v.feedback && (
                    <span className="small">{v.feedback}</span>
                  )}
                </label>
              );
            })}
          </div>
          <div className="row">
            <Button kind="primary" type="submit" disabled={!filled || revealed}>
              Check answer
            </Button>
            <Button
              disabled={hints >= problem.hints.length}
              onClick={() => setHints(hints + 1)}
            >
              {hints ? 'Another hint' : 'Hint'} ({problem.hints.length - hints}{' '}
              left)
            </Button>
            <Button onClick={() => setRevealed(true)} disabled={revealed}>
              Show solution
            </Button>
          </div>
        </form>
        <div aria-live="polite" className="stack tight">
          {right && <p className="note good">Correct.</p>}
          {problem.hints.slice(0, hints).map((h, i) => (
            <p key={i} className="note">
              <strong>Hint {i + 1}.</strong> {h}
            </p>
          ))}
        </div>
      </Panel>
      {(revealed || right) && (
        <Panel title="Solution">
          <dl className="pairs mono">
            {problem.fields.map((f) => (
              <div key={f.key} style={{ display: 'contents' }}>
                <dt>{f.label}</dt>
                <dd>{problem.answers[f.key]}</dd>
              </div>
            ))}
          </dl>
          <ol className="numbered">
            {problem.solution.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <Visual v={problem.visual} />
        </Panel>
      )}
    </>
  );
}

function Visual({ v }: { v?: ExamVisual }) {
  const drawn = useMemo(() => {
    if (!v) return null;
    if (v.type === 'cpu') {
      const r = runCpuLab(v.jobs, {
        scheduler: v.scheduler,
        quantum: v.quantum,
        contextSwitchCost: 0,
      });
      return (
        <Gantt
          segments={r.gantt}
          end={r.system.elapsed}
          name="exam-gantt"
          color={(pid) => hue(pid - 1)}
        />
      );
    }
    if (v.type === 'pages')
      return (
        <Trace
          r={simulateReplacement(
            v.refs.map((page) => ({ page })),
            v.frames,
            v.policy,
          )}
        />
      );
    const input = {
      requests: v.cylinders.map((cylinder) => ({ cylinder })),
      head: v.head,
      direction: v.direction,
      min: 0,
      max: v.max,
    };
    return <Movement r={simulateDisk(v.algorithm, input)} input={input} />;
  }, [v]);
  return drawn;
}
