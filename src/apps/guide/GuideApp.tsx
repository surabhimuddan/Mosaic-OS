import { Check as Tick } from 'lucide-react';
import { useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import { GUIDED_LABS, type Lab, type LabTool } from '../../features/labs/labs';
import { record, useProgress } from '../../stores/progress';
import { ScenarioPlayer } from '../../ui/ScenarioPlayer';
import { Button, CopyButton, Panel, Tabs } from '../../ui/controls';
import { Banker } from '../deadlock/Banker';
import { GraphLab } from '../deadlock/GraphLab';
import { Prevention } from '../deadlock/LiveLocks';
import { DiskLab } from '../disk/DiskApp';
import { FileAllocationLab } from '../disk/FileAllocationLab';
import { Contiguous } from '../memory/Allocation';
import { Replacement } from '../memory/Replacement';
import SchedulerApp from '../scheduler/SchedulerApp';
import { SyncLab } from '../sync/SyncLab';

export default function GuideApp({ params, act }: AppProps) {
  const [no, setNo] = useState(params.lab ?? '01');
  const progress = useProgress();
  const lab = GUIDED_LABS.find((l) => l.no === no) ?? GUIDED_LABS[0];
  const done = GUIDED_LABS.filter((l) => progress[`lab:${l.no}`]?.done).length;
  return (
    <div className="sidebar-app">
      <nav aria-label="Labs">
        <p className="small muted">{done} of 20 completed</p>
        {GUIDED_LABS.map((l) => (
          <button
            key={l.no}
            type="button"
            aria-current={l === lab ? 'page' : undefined}
            onClick={() => setNo(l.no)}
          >
            <span>
              {l.no} {l.title}
            </span>
            {progress[`lab:${l.no}`]?.done && (
              <Tick size={14} aria-label="completed" />
            )}
          </button>
        ))}
      </nav>
      <LabView key={lab.no} lab={lab} act={act} />
    </div>
  );
}

type Tab = 'theory' | 'lab' | 'review';

function LabView({ lab, act }: { lab: Lab; act: AppProps['act'] }) {
  const [tab, setTab] = useState<Tab>('theory');
  const done = useProgress((p) => p[`lab:${lab.no}`]?.done ?? false);
  return (
    <div className="app">
      <Tabs
        label={lab.title}
        value={tab}
        onChange={(t) => {
          setTab(t);
          act(`lab ${lab.no}`, [{ op: 'COMPUTE', ms: 1 }]);
        }}
        tabs={[
          { value: 'theory', label: 'Prepare' },
          { value: 'lab', label: 'Experiment' },
          { value: 'review', label: 'Review' },
        ]}
      />
      <div className="page">
        {tab === 'theory' && (
          <>
            <Panel title={`Lab ${lab.no}: ${lab.title}`}>
              <p>
                <strong>Aim.</strong> {lab.aim}
              </p>
              <p className="muted">
                Before you start: {lab.prerequisites.join('; ')}.
              </p>
            </Panel>
            <Panel title="Theory">
              {lab.theory.map((t) => (
                <p key={t}>{t}</p>
              ))}
            </Panel>
            <div className="cols wide">
              <Panel title="Algorithm">
                <ol className="numbered">
                  {lab.algorithm.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ol>
              </Panel>
              <Panel title="Pseudocode">
                <pre className="formula">{lab.pseudocode}</pre>
              </Panel>
            </div>
            <div>
              <Button kind="primary" onClick={() => setTab('lab')}>
                Go to the experiment
              </Button>
            </div>
          </>
        )}
        {tab === 'lab' && (
          <>
            <Panel title="What to do">
              <p>{lab.setup}</p>
              <ol className="numbered">
                {lab.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </Panel>
            {lab.tools.map((t, i) => (
              <section key={i} className="stack embedded">
                <Tool tool={t} act={act} />
              </section>
            ))}
            <div>
              <Button kind="primary" onClick={() => setTab('review')}>
                Compare with the expected output
              </Button>
            </div>
          </>
        )}
        {tab === 'review' && (
          <>
            <div className="cols wide">
              <Panel title="Expected output">
                <ul className="ticks">
                  {lab.output.map((o) => (
                    <li key={o.text}>{o.text}</li>
                  ))}
                </ul>
                <p>{lab.explanation}</p>
              </Panel>
              <Panel title="Common mistakes">
                <ul className="ticks">
                  {lab.mistakes.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </Panel>
            </div>
            <Panel title="Viva questions">
              <p className="muted small">
                Answer aloud first, then open the answer.
              </p>
              {lab.viva.map(([q, a]) => (
                <details key={q}>
                  <summary>{q}</summary>
                  <p style={{ paddingTop: 5 }}>{a}</p>
                </details>
              ))}
            </Panel>
            <Panel title="Exercise">
              <p>{lab.exercise}</p>
            </Panel>
            <Panel
              title={`Reference code in ${lab.code.lang === 'c' ? 'C' : 'Python'}`}
              actions={<CopyButton text={lab.code.text}>Copy</CopyButton>}
            >
              <pre className="formula">{lab.code.text}</pre>
              <p className="small muted">
                For your own machine. MOSAIC never executes it.
                {lab.code.lang === 'c' &&
                  ' On Windows, compile it under WSL or another POSIX environment.'}
              </p>
            </Panel>
            <div className="row">
              <Button
                kind={done ? undefined : 'primary'}
                onClick={() => record(`lab:${lab.no}`, { done: !done })}
              >
                {done ? 'Mark as not completed' : 'Mark as completed'}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Tool({ tool, act }: { tool: LabTool; act: AppProps['act'] }) {
  switch (tool.type) {
    case 'scenario':
      return (
        <ScenarioPlayer
          id={tool.id}
          showMemory={tool.id === 'demand-paging' || tool.id === 'thrashing'}
        />
      );
    case 'sync':
      return <SyncLab id={tool.lab} />;
    case 'cpu':
      return <SchedulerApp act={act} params={{}} />;
    case 'memory':
      return tool.tab === 'contiguous' ? <Contiguous /> : <Replacement />;
    case 'deadlock':
      return tool.tab === 'graph' ? (
        <GraphLab />
      ) : tool.tab === 'banker' ? (
        <Banker />
      ) : (
        <Prevention />
      );
    case 'disk':
      return tool.tab === 'disk' ? <DiskLab /> : <FileAllocationLab />;
  }
}
