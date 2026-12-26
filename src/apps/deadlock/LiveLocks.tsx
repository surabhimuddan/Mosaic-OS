import { useState } from 'react';
import { command, useKernel, useView } from '../../stores/kernel';
import { notify } from '../../stores/ui';
import { deadlockPair } from '../../kernel/shell/Shell';
import { explore } from '../../kernel/synchronization/ConcurrencyVM';
import {
  diningProblem,
  type DiningStrategy,
} from '../../kernel/synchronization/Problems';
import { Button, DataTable, Panel } from '../../ui/controls';
import { hue, plural } from '../../ui/format';
import { EventList, ProcChip } from '../../ui/kernelViews';

export function LiveLocks() {
  const view = useView();
  const log = useKernel((s) => s.log);
  if (!view) return null;
  const threads = view.processes.flatMap((p) =>
    p.threads.map((t) => ({ ...t, proc: p.name })),
  );
  const who = (tid: number | null) => {
    const t = threads.find((x) => x.tid === tid);
    return t ? <ProcChip pid={t.pid} name={t.proc} /> : '–';
  };
  const events = log
    .filter((e) => /^LOCK|DEADLOCK/.test(e.type))
    .slice(-14)
    .reverse();
  const start = async () => {
    for (const spec of deadlockPair()) {
      const r = await command({ type: 'spawn', spec });
      if (!r.ok) return notify('Not started', r.error, 'bad');
    }
  };
  return (
    <>
      <p className="muted">
        Two processes take the same two locks in opposite order on the machine
        behind this desktop. Everything else keeps running, which is what makes
        real deadlocks easy to miss.
      </p>
      <div className="row">
        <Button kind="primary" onClick={() => void start()}>
          Start the two processes
        </Button>
      </div>
      <p className={`note ${view.deadlock ? 'bad' : 'good'}`}>
        {view.deadlock ? (
          <>
            <strong>Deadlock.</strong>{' '}
            {[...view.deadlock, view.deadlock[0]].join(' waits for ')}.
            Terminate one of them to recover.
          </>
        ) : (
          'No cycle in the wait-for graph.'
        )}
      </p>
      <div className="cols wide">
        <Panel title="Locks">
          <DataTable
            columns={[
              { key: 'n', label: 'Mutex', cell: (m) => <code>{m.name}</code> },
              { key: 'o', label: 'Held by', cell: (m) => who(m.owner) },
              {
                key: 'w',
                label: 'Waiting',
                cell: (m) =>
                  m.waiters.length
                    ? m.waiters.map((t) => <span key={t}>{who(t)}</span>)
                    : '–',
              },
              {
                key: 'a',
                label: 'Recover',
                cell: (m) => {
                  const pid = threads.find((t) => t.tid === m.owner)?.pid;
                  return pid === undefined ? (
                    ''
                  ) : (
                    <Button
                      small
                      kind="danger"
                      onClick={() =>
                        void command({ type: 'kill', pid }).then(
                          (r) => !r.ok && notify('Not ended', r.error, 'bad'),
                        )
                      }
                    >{`End P${pid}`}</Button>
                  );
                },
              },
            ]}
            rows={view.mutexes}
            rowKey={(m) => m.name}
            empty="No mutex exists yet."
          />
        </Panel>
        <Panel title="Lock events">
          <EventList
            events={events}
            config={view.config}
            emptyText="No lock has been used yet."
          />
        </Panel>
      </div>
    </>
  );
}

const STRATEGIES: {
  id: DiningStrategy;
  name: string;
  removes: string;
  cost: string;
}[] = [
  {
    id: 'naive',
    name: 'No prevention',
    removes: 'nothing',
    cost: 'Deadlock is possible',
  },
  {
    id: 'ordered',
    name: 'Order the resources',
    removes: 'circular wait',
    cost: 'Every program must follow one global order',
  },
  {
    id: 'waiter',
    name: 'Take all or nothing',
    removes: 'hold and wait',
    cost: 'Resources are held before they are needed, so fewer can work at once',
  },
  {
    id: 'limited',
    name: 'Admit one fewer',
    removes: 'circular wait',
    cost: 'One process must stay outside although resources may be free',
  },
];

export function Prevention() {
  const [results, setResults] = useState<
    Record<string, ReturnType<typeof explore>>
  >({});
  return (
    <>
      <p className="muted">
        Prevention removes one of the four conditions for good. Each strategy
        below is applied to four processes in a ring that share four resources,
        and every reachable interleaving is searched.
      </p>
      <div>
        <Button
          kind="primary"
          onClick={() =>
            setResults(
              Object.fromEntries(
                STRATEGIES.map((x) => [
                  x.id,
                  explore(diningProblem(4, 1, x.id)),
                ]),
              ),
            )
          }
        >
          Search all interleavings
        </Button>
      </div>
      <DataTable
        caption="Prevention strategies"
        columns={[
          {
            key: 'n',
            label: 'Strategy',
            cell: (x) => <strong>{x.name}</strong>,
          },
          { key: 'r', label: 'Removes', cell: (x) => x.removes },
          { key: 'c', label: 'Price', cell: (x) => x.cost },
          {
            key: 'd',
            label: 'Result',
            cell: (x) => {
              const r = results[x.id];
              if (!r) return <span className="muted">not searched</span>;
              return (
                <span>
                  <span className={`tag ${r.deadlock ? 'bad' : 'good'}`}>
                    {r.deadlock
                      ? 'can deadlock'
                      : r.complete
                        ? 'cannot deadlock'
                        : 'none found'}
                  </span>{' '}
                  <span className="small muted">
                    {plural(r.states, 'state')}
                  </span>
                </span>
              );
            },
          },
        ]}
        rows={STRATEGIES}
        rowKey={(x) => x.id}
      />
      {results.naive?.deadlock && (
        <Panel title="The shortest way into deadlock">
          <div className="row">
            {results.naive.deadlock.schedule.map((t, i) => (
              <span key={i} className="chip" style={{ borderColor: hue(t) }}>
                P{t}
              </span>
            ))}
          </div>
          <p className="muted">{results.naive.deadlock.blocked.join('; ')}.</p>
        </Panel>
      )}
      <Panel title="The other two conditions">
        <p>
          <strong>Mutual exclusion</strong> can be removed when a resource can
          be shared or queued. A printer spooler does this: processes write to a
          queue, and only the spooler touches the printer.
        </p>
        <p>
          <strong>No preemption</strong> can be removed when state can be saved
          and restored, as with the CPU or a page frame. A half-written file or
          a held mutex cannot be taken away safely.
        </p>
      </Panel>
    </>
  );
}
