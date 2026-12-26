import { useMemo, useState } from 'react';
import { scenarioById } from '../features/scenarios/scenarios';
import { Session } from '../kernel/debugging/Session';
import {
  buildView,
  diffViews,
  type KernelView,
} from '../kernel/debugging/View';
import type { GanttSegment } from '../kernel/metrics/Timeline';
import { Kernel } from '../kernel/core/Kernel';
import { Recorder } from '../kernel/metrics/Timeline';
import { SCHEDULERS, type SchedulerId } from '../kernel/core/SystemConfig';
import { POLICIES } from '../kernel/scheduling';
import { Button, DataTable, NumberField, Panel, Select } from './controls';
import { Gantt } from './Gantt';
import { instrText } from './instr';
import { EventList, FrameGrid, ProcChip, StateTag, Why } from './kernelViews';
import { StepControls, useStepper } from './stepper';

const MAX_EVENTS = 4000;

const viewAt = (session: Session, step: number): KernelView => {
  const rec = new Recorder();
  rec.enabled = false;
  return buildView(new Kernel(session.stateAt(step), rec));
};

// runs on its own kernel, not on the live one
export function ScenarioPlayer({
  id,
  showMemory,
}: {
  id: string;
  showMemory?: boolean;
}) {
  const sc = scenarioById(id);
  const base = sc.config.scheduler ?? 'fcfs';
  const [scheduler, setScheduler] = useState<SchedulerId>(base);
  const [quantum, setQuantum] = useState(sc.config.quantum ?? 4);
  const { session, total } = useMemo(() => {
    const s = new Session(
      { ...sc.config, scheduler, quantum },
      { interval: 60 },
    );
    for (const c of sc.setup) s.dispatch(structuredClone(c));
    s.run(MAX_EVENTS);
    return { session: s, total: s.step };
  }, [sc, scheduler, quantum]);
  const st = useStepper(total + 1, session, 'first', 420);
  const view = useMemo(() => viewAt(session, st.index), [session, st.index]);
  const diff = useMemo(
    () => (st.index ? diffViews(viewAt(session, st.index - 1), view) : []),
    [session, st.index, view],
  );
  const [bar, setBar] = useState<{ of: Session; g: GanttSegment } | null>(null);
  const log = useMemo(() => session.logAt(st.index), [session, st.index]);
  const now = view.now;
  const end = session.kernel.s.now;
  const segments = session.kernel.rec.gantt.items
    .filter((g) => g.start < now || st.index === total)
    .map((g) => (g.end > now && st.index < total ? { ...g, end: now } : g));
  const picked = bar?.of === session ? bar.g : null;
  const why =
    picked &&
    session.kernel.rec.log.items.find((e) => e.seq === picked.decision);
  const fresh = log.filter((e) => e.step === st.index);
  const shared = [
    ...view.shared.map(([k, v]) => [`shared ${k}`, String(v)]),
    ...view.mutexes.map((m) => [
      `mutex ${m.name}`,
      m.owner === null ? 'free' : 'held',
    ]),
    ...view.semaphores.map((s) => [`semaphore ${s.name}`, String(s.value)]),
    ...view.channels.map((c) => [
      `channel ${c.name}`,
      `${c.buffer.length} of ${c.capacity}${c.buffer.length ? `: ${c.buffer.map((x) => x.data).join(', ')}` : ''}`,
    ]),
  ];
  return (
    <Panel
      title={sc.title}
      actions={
        <Button small onClick={() => st.go(0)}>
          Restart
        </Button>
      }
    >
      <p>{sc.summary}</p>
      <div className="toolbar">
        <Select
          label="Scheduler"
          value={scheduler}
          onChange={setScheduler}
          options={SCHEDULERS.map((value) => ({
            value,
            label: POLICIES[value].name,
          }))}
        />
        {POLICIES[scheduler].usesQuantum && (
          <NumberField
            label="Quantum (ms)"
            value={quantum}
            min={1}
            max={100}
            onChange={setQuantum}
          />
        )}
      </div>
      <Gantt
        segments={segments}
        end={Math.max(1, end)}
        playhead={now}
        selected={picked}
        onSelect={(g) => setBar(g && { of: session, g })}
        name={`scenario-${id}`}
      />
      <StepControls
        s={st}
        noun="Event"
        extra={<span className="mono small">t = {now} ms</span>}
      />
      {why && <Why event={why} config={view.config} />}
      <div className="cols wide">
        <div className="stack tight">
          <h3>What just happened</h3>
          <EventList
            events={fresh.slice(-6)}
            config={view.config}
            origin={now}
            emptyText={
              st.index
                ? 'An internal timer tick with nothing to log.'
                : 'Press Next to process the first event.'
            }
          />
          {diff.length > 0 && (
            <ul className="plain small muted">
              {diff.slice(0, 6).map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="stack tight">
          <h3>Look for</h3>
          <ul className="ticks">
            {sc.watch.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      </div>
      <DataTable
        caption="Processes and threads"
        columns={[
          {
            key: 'p',
            label: 'Process',
            cell: ({ p, t }) => (
              <ProcChip
                pid={p.pid}
                name={p.threads.length > 1 ? `${p.name} / ${t.name}` : p.name}
              />
            ),
          },
          {
            key: 'pp',
            label: 'Parent',
            num: true,
            cell: ({ p }) => p.ppid || '–',
          },
          {
            key: 's',
            label: 'State',
            cell: ({ t, p }) =>
              p.state === 'TERMINATED' && !p.reaped ? (
                <span className="tag bad">zombie</span>
              ) : (
                <StateTag state={t.state} />
              ),
          },
          {
            key: 'i',
            label: 'Next instruction',
            cell: ({ t }) =>
              t.state === 'TERMINATED' ? (
                '–'
              ) : (
                <code>{instrText(t.upcoming[0])}</code>
              ),
          },
          {
            key: 'r',
            label: 'Registers',
            cell: ({ t }) => (
              <span className="mono small">
                {Object.entries(t.regs)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(' ') || '–'}
              </span>
            ),
          },
          { key: 'c', label: 'CPU ms', num: true, cell: ({ t }) => t.cpuTime },
        ]}
        rows={view.processes.flatMap((p) => p.threads.map((t) => ({ p, t })))}
        rowKey={({ t }) => t.tid}
      />
      {shared.length > 0 && (
        <dl className="pairs mono">
          {shared.map(([k, v]) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {showMemory && <FrameGrid view={view} />}
    </Panel>
  );
}
