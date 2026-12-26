import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { branchFrom, restoreRun } from '../../desktop/controller';
import type { AppProps } from '../../desktop/registry';
import type { LogEvent } from '../../kernel/core/EventTypes';
import type { InvariantReport } from '../../kernel/debugging/Invariants';
import { openSegments } from '../../kernel/debugging/View';
import { deleteRun, listRuns, putRun } from '../../storage/db';
import { parseJson, savedRunSchema } from '../../storage/schemas';
import {
  call,
  returnToLive,
  seek,
  useHistory,
  useKernel,
  useView,
} from '../../stores/kernel';
import { confirm, notify } from '../../stores/ui';
import {
  Button,
  DataTable,
  IconButton,
  Panel,
  Select,
  Tabs,
} from '../../ui/controls';
import { download, plural, procColor } from '../../ui/format';
import { Gantt } from '../../ui/Gantt';
import type { GanttSegment } from '../../kernel/metrics/Timeline';
import {
  EventList,
  FrameGrid,
  ProcChip,
  StateTag,
  Why,
  typeText,
} from '../../ui/kernelViews';

type Tab = 'events' | 'time' | 'runs' | 'checks';

export default function InspectorApp({ params }: AppProps) {
  const [tab, setTab] = useState<Tab>((params.tab as Tab) ?? 'events');
  // event ids don't survive a reboot or replay
  const epoch = useKernel((s) => s.epoch);
  return (
    <div className="app">
      <Tabs
        label="Kernel Inspector"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'events', label: 'Events and reasons' },
          { value: 'time', label: 'Time travel' },
          { value: 'runs', label: 'Recorded runs' },
          { value: 'checks', label: 'Invariants' },
        ]}
      />
      {tab === 'events' ? (
        <Events key={epoch} />
      ) : tab === 'time' ? (
        <TimeTravel key={epoch} />
      ) : tab === 'runs' ? (
        <Runs />
      ) : (
        <Checks />
      )}
    </div>
  );
}

const GROUPS: Record<string, (t: string) => boolean> = {
  Everything: () => true,
  Scheduling: (t) =>
    /DISPATCHED|PREEMPT|QUANTUM|SWITCH|IDLE|READY|PRIORITY|QUEUE_LEVEL/.test(t),
  Memory: (t) => /PAGE|TLB|MEMORY|SEGMENT/.test(t),
  'System calls': (t) => /SYSTEM_CALL|INTERRUPT/.test(t),
  'Disk and files': (t) => /IO_|FILE/.test(t),
  Synchronisation: (t) =>
    /LOCK|SEMAPHORE|SHARED|MESSAGE|DEADLOCK|RESOURCE/.test(t),
  'Process life': (t) => /PROCESS_|THREAD_|BOOT/.test(t),
};

function Events() {
  const view = useView();
  const { log } = useHistory();
  const [group, setGroup] = useState('Everything');
  const [pid, setPid] = useState('');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<LogEvent | null>(null);
  const [frozen, setFrozen] = useState<LogEvent[] | null>(null);
  const source = frozen ?? log;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return source
      .filter(
        (e) =>
          GROUPS[group](e.type) &&
          (!pid || e.pid === Number(pid)) &&
          (!q ||
            e.message.toLowerCase().includes(q) ||
            typeText(e.type).includes(q)),
      )
      .slice(-250)
      .reverse();
  }, [source, group, pid, query]);
  if (!view) return null;
  // finished processes leave the table but can still be filtered
  const gone = pid !== '' && !view.processes.some((p) => String(p.pid) === pid);
  return (
    <div className="split">
      <div className="page">
        <div className="toolbar">
          <Select
            label="Show"
            value={group}
            onChange={setGroup}
            options={Object.keys(GROUPS).map((g) => ({ value: g, label: g }))}
          />
          <Select
            label="Process"
            value={pid}
            onChange={setPid}
            options={[
              { value: '', label: 'All' },
              ...(gone ? [{ value: pid, label: `P${pid} (finished)` }] : []),
              ...view.processes.map((p) => ({
                value: String(p.pid),
                label: `P${p.pid} ${p.name}`,
              })),
            ]}
          />
          <label className="field grow">
            <span>Search</span>
            <input
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. page fault"
            />
          </label>
          <Button
            pressed={frozen !== null}
            onClick={() => setFrozen(frozen ? null : log)}
          >
            {frozen ? 'Follow live' : 'Hold list'}
          </Button>
        </div>
        <DataTable
          caption="Kernel events, newest first"
          columns={[
            { key: 't', label: 'Time', num: true, cell: (e) => e.time },
            {
              key: 'k',
              label: 'Event',
              cell: (e) => <span className="small">{typeText(e.type)}</span>,
            },
            {
              key: 'm',
              label: 'What happened',
              cell: (e) => (
                <span className="row" style={{ flexWrap: 'nowrap' }}>
                  <i
                    className="swatch"
                    style={{ background: procColor(e.pid) }}
                  />
                  {e.message}
                </span>
              ),
            },
          ]}
          rows={shown}
          rowKey={(e) => e.seq}
          selected={picked?.seq ?? null}
          onSelect={(e) => {
            setPicked(e);
            // freeze the list while reading an entry
            setFrozen((f) => f ?? log);
          }}
          empty="No event matches."
        />
      </div>
      <aside className="page side" aria-label="Explanation">
        {picked ? (
          <>
            <Why event={picked} config={view.config} />
            <Button onClick={() => void seek(picked.step)}>
              Travel to this moment
            </Button>
          </>
        ) : (
          <div className="empty">
            <h3>Why did this happen?</h3>
            <p>
              Select an event. The explanation uses the values the kernel
              recorded when it took the decision.
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}

function TimeTravel() {
  const live = useKernel((s) => s.live);
  const past = useKernel((s) => s.past);
  const { gantt } = useHistory();
  const [bar, setBar] = useState<GanttSegment | null>(null);
  const log = useKernel((s) => s.log);
  if (!live) return null;
  const view = past?.view ?? live;
  const max = live.step;
  const from = Math.max(0, view.now - 120);
  const recent = [...gantt, ...openSegments(view)].filter((g) => g.end > from);
  const decision = bar && log.find((e) => e.seq === bar.decision);
  return (
    <div className="page">
      <Panel
        title="Timeline"
        actions={
          past ? (
            <Button small kind="primary" onClick={returnToLive}>
              Return to live
            </Button>
          ) : (
            <span className="tag good">live</span>
          )
        }
      >
        <div className="steps">
          <IconButton
            label="One event back"
            disabled={view.step <= 0}
            onClick={() => void seek(view.step - 1)}
          >
            <ChevronLeft size={16} />
          </IconButton>
          <input
            type="range"
            min={0}
            max={max}
            value={view.step}
            aria-label="Event number"
            onChange={(e) => void seek(Number(e.target.value))}
          />
          <IconButton
            label="One event forward"
            disabled={view.step >= max}
            onClick={() => void seek(view.step + 1)}
          >
            <ChevronRight size={16} />
          </IconButton>
          <span className="mono small">
            event {view.step} of {max}, t = {view.now} ms
          </span>
        </div>
        <p className="muted small">
          Moving the slider pauses the machine and rebuilds that moment from a
          snapshot plus the recorded commands. The live run stays as it is until
          you branch.
        </p>
        <div className="row">
          <Button
            disabled={!past}
            onClick={() => past && branchFrom(past.view.step)}
          >
            Branch from here
          </Button>
          <Button
            onClick={() => {
              returnToLive();
              void call('stepInstruction', {}).catch(() => undefined);
            }}
          >
            Step one instruction
          </Button>
        </div>
      </Panel>
      <Panel
        title={
          past
            ? `What event ${past.view.step} changed`
            : 'What an event changes'
        }
      >
        {past ? (
          <div className="cols">
            <ul className="plain">
              {past.diff.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
              {!past.diff.length && (
                <li className="muted">Nothing visible changed.</li>
              )}
            </ul>
            <EventList
              events={past.events}
              config={view.config}
              origin={view.now}
              emptyText="The log no longer holds events from this far back."
            />
          </div>
        ) : (
          <p className="muted">
            Step back to compare the machine before and after a single event.
          </p>
        )}
      </Panel>
      <Panel title="CPU, last 120 ms">
        <Gantt
          segments={recent}
          start={from}
          end={Math.max(view.now, from + 1)}
          selected={bar}
          onSelect={setBar}
          playhead={view.now}
          name="mosaic-kernel"
        />
        {decision && <Why event={decision} config={view.config} />}
      </Panel>
      <div className="cols">
        <Panel title="Processes then">
          <DataTable
            columns={[
              {
                key: 'p',
                label: 'Process',
                cell: (p) => <ProcChip pid={p.pid} name={p.name} />,
              },
              {
                key: 's',
                label: 'State',
                cell: (p) => <StateTag state={p.state} />,
              },
              { key: 'c', label: 'CPU ms', num: true, cell: (p) => p.cpu },
            ]}
            rows={view.processes.filter((p) => p.state !== 'TERMINATED')}
            rowKey={(p) => p.pid}
          />
        </Panel>
        <Panel title="Memory then">
          <FrameGrid view={view} />
        </Panel>
      </div>
    </div>
  );
}

const REFUSED = 'This browser refuses to store data. Private windows often do.';

type StoredRun = Awaited<ReturnType<typeof listRuns>>[number];

function Runs() {
  const [runs, setRuns] = useState<StoredRun[]>([]);
  const [name, setName] = useState('');
  const refresh = () => void listRuns().then(setRuns);
  useEffect(refresh, []);
  const save = async () => {
    try {
      const run = await call('save', {
        name: name.trim() || `Run at ${useKernel.getState().live?.now ?? 0} ms`,
      });
      if (!(await putRun(run))) throw new Error(REFUSED);
      setName('');
      refresh();
      notify(
        'Run saved',
        `${run.step} events, ${plural(run.journal.length, 'command')}`,
        'good',
      );
    } catch (e) {
      notify('Not saved', (e as Error).message, 'bad');
    }
  };
  const exportRun = (r: StoredRun) => {
    try {
      download(
        `${r.name.replace(/[^\p{L}\p{N}_-]+/gu, '-')}.json`,
        JSON.stringify(savedRunSchema.parse(r)),
        'application/json',
      );
    } catch {
      notify(
        'Cannot export this run',
        'It was saved by an older version in a form that is no longer valid.',
        'bad',
      );
    }
  };
  const load = (run: StoredRun) =>
    confirm({
      title: `Replay “${run.name}”?`,
      body: 'The current machine is replaced by the recorded one. Your own files are stored first and return at the next reboot.',
      confirm: 'Replay',
      onConfirm: () => {
        const checked = savedRunSchema.safeParse(run);
        if (!checked.success)
          return notify(
            'Replay failed',
            'This run was saved in a form that is no longer valid.',
            'bad',
          );
        restoreRun(checked.data).catch((e: Error) =>
          notify('Replay failed', e.message, 'bad'),
        );
      },
    });
  const importFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      if (f.size > 20_000_000)
        throw new Error('This file is larger than 20 MB.');
      const run = parseJson(savedRunSchema, await f.text());
      if (!(await putRun(run))) throw new Error(REFUSED);
      refresh();
      notify(
        `Imported “${run.name}”`,
        `${run.step} events. Press Replay to rebuild it.`,
        'good',
      );
    } catch (e) {
      notify('Cannot import this run', (e as Error).message, 'bad');
    }
  };
  return (
    <div className="page">
      <p className="muted">
        A run is stored as its starting configuration plus every command with
        its exact position. Replaying it rebuilds the same machine, event by
        event.
      </p>
      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="field grow">
          <span>Name</span>
          <input
            className="input"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            placeholder="Deadlock at 400 ms"
          />
        </label>
        <Button kind="primary" type="submit">
          Save the current run
        </Button>
        <label className="btn">
          Import
          <input
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={(e) => {
              void importFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </form>
      <DataTable
        caption="Recorded runs"
        columns={[
          {
            key: 'n',
            label: 'Name',
            cell: (r: StoredRun) => <strong>{r.name}</strong>,
          },
          {
            key: 'w',
            label: 'Saved',
            cell: (r) => new Date(r.savedAt).toLocaleString(),
          },
          { key: 'e', label: 'Events', num: true, cell: (r) => r.step },
          { key: 't', label: 'Virtual ms', num: true, cell: (r) => r.time },
          {
            key: 'a',
            label: 'Actions',
            cell: (r) => (
              <span className="row">
                <Button small onClick={() => load(r)}>
                  Replay
                </Button>
                <Button small onClick={() => exportRun(r)}>
                  Export
                </Button>
                <Button
                  small
                  kind="danger"
                  onClick={() =>
                    confirm({
                      title: `Delete “${r.name}”?`,
                      body: 'The recording cannot be recovered.',
                      confirm: 'Delete',
                      danger: true,
                      onConfirm: () => void deleteRun(r.id).then(refresh),
                    })
                  }
                >
                  Delete
                </Button>
              </span>
            ),
          },
        ]}
        rows={runs}
        rowKey={(r) => r.id}
        empty="No recorded runs yet. Save one to replay it later or to share it as a file."
      />
    </div>
  );
}

function Checks() {
  const [reports, setReports] = useState<InvariantReport[] | null>(null);
  const [at, setAt] = useState(0);
  const run = () =>
    void call('invariants', {}).then(
      (r) => {
        setReports(r);
        setAt(useKernel.getState().live?.now ?? 0);
      },
      () => undefined,
    );
  useEffect(run, []);
  const bad = reports?.filter((r) => r.violations.length) ?? [];
  return (
    <div className="page">
      <p className="muted">
        These statements must hold in every state of the machine. The test suite
        checks them after each event of hundreds of random workloads; here you
        can check the live machine.
      </p>
      <div className="toolbar">
        <Button kind="primary" onClick={run}>
          Check now
        </Button>
        {reports && (
          <span className={`tag ${bad.length ? 'bad' : 'good'}`}>
            {bad.length
              ? `${bad.length} violated`
              : `all ${reports.length} hold`}{' '}
            at {at} ms
          </span>
        )}
      </div>
      <DataTable
        columns={[
          {
            key: 'i',
            label: 'Invariant',
            cell: (r: InvariantReport) => r.name,
          },
          {
            key: 's',
            label: 'Result',
            cell: (r) =>
              r.violations.length ? (
                <span className="tag bad">{r.violations.join('; ')}</span>
              ) : (
                <span className="tag good">holds</span>
              ),
          },
        ]}
        rows={reports ?? []}
        rowKey={(r) => r.name}
      />
    </div>
  );
}
