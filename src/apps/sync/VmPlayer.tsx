import { useState, type ReactNode } from 'react';
import {
  createVm,
  explore,
  finished,
  lockCycle,
  regionOf,
  runVm,
  runnable,
  stepVm,
  stuck,
  type Exploration,
  type VmProblem,
  type VmState,
} from '../../kernel/synchronization/ConcurrencyVM';
import { Button, Panel, Segmented } from '../../ui/controls';
import { hue, plural } from '../../ui/format';
import { StepControls, useStepper } from '../../ui/stepper';

export function VmPlayer({
  problem,
  visual,
}: {
  problem: VmProblem;
  visual: (s: VmState) => ReactNode;
}) {
  const [hist, setHist] = useState<{ p: VmProblem; states: VmState[] }>(() => ({
    p: problem,
    states: [createVm(problem)],
  }));
  if (hist.p !== problem) setHist({ p: problem, states: [createVm(problem)] });
  const states = hist.p === problem ? hist.states : [createVm(problem)];
  const [quantum, setQuantum] = useState<'1' | '2' | '4'>('1');
  const s = useStepper(states.length, problem, 'last', 420);
  const now = states[s.index];
  const [found, setFound] = useState<{
    p: VmProblem;
    r: Exploration | 'busy';
  } | null>(null);
  const search = found?.p === problem ? found.r : null;
  const wrong =
    search !== null &&
    search !== 'busy' &&
    problem.expected !== undefined &&
    search.outcomes.some((o) => o.outcome !== problem.expected);

  const load = (next: VmState[], at: number) => {
    setHist({ p: problem, states: next });
    s.jump(at);
  };
  const step = (i: number) => {
    const next = [...states.slice(0, s.index + 1), stepVm(problem, now, i)];
    load(next, next.length - 1);
  };
  const play = (next: VmState[]) => load(next, next.length - 1);
  const ok = runnable(now);
  const cycle = lockCycle(now);
  const end = now.violation
    ? 'violation'
    : stuck(now)
      ? 'stuck'
      : finished(now)
        ? 'done'
        : null;
  const result = problem.outcome(now);
  const names = (list: number[]) =>
    list.map((i) => problem.threads[i].name).join(' → ');

  return (
    <>
      <Panel
        title="State"
        actions={
          <>
            <Button
              small
              onClick={() =>
                play(
                  runVm(problem, {
                    kind: 'round-robin',
                    quantum: Number(quantum),
                  }),
                )
              }
            >
              Run round robin
            </Button>
            <Segmented
              label="Instructions per turn"
              value={quantum}
              onChange={setQuantum}
              options={(['1', '2', '4'] as const).map((value) => ({
                value,
                label: value,
              }))}
            />
            <Button
              small
              onClick={() => play(runVm(problem, { kind: 'sequential' }))}
            >
              Run one after another
            </Button>
            <Button small onClick={() => load([createVm(problem)], 0)}>
              Restart
            </Button>
          </>
        }
      >
        <div className="vm-visual">{visual(now)}</div>
        <StepControls s={s} noun="Step" />
        <p
          aria-live="polite"
          className={`note ${end === 'violation' || end === 'stuck' ? 'bad' : end === 'done' ? (!problem.expected || result === problem.expected ? 'good' : 'bad') : ''}`}
        >
          {end === 'violation' ? (
            <>
              <strong>Invariant broken.</strong> {now.violation}.
            </>
          ) : end === 'stuck' ? (
            <>
              <strong>Deadlock.</strong>{' '}
              {cycle
                ? `Each waits for the next: ${names([...cycle, cycle[0]])}.`
                : 'Every remaining thread waits for a signal that nobody is left to send.'}
            </>
          ) : end === 'done' ? (
            <>
              <strong>Finished: {result}.</strong>{' '}
              {problem.expected && result !== problem.expected
                ? `A correct program always ends with ${problem.expected}.`
                : 'This is the correct result.'}
            </>
          ) : now.last ? (
            <>
              {problem.threads[now.last.thread].name} ran{' '}
              <code>{now.last.text}</code>. {now.last.effect}
            </>
          ) : (
            'You are the scheduler. Choose which thread runs its next instruction.'
          )}
        </p>
      </Panel>
      <div className="vm-threads">
        {problem.threads.map((t, i) => {
          const th = now.threads[i];
          const cur = th.status === 'blocked' ? th.pc - 1 : th.pc;
          const from = Math.max(0, Math.min(cur - 3, t.program.length - 9));
          const reg = regionOf(problem, now, i);
          return (
            <section
              key={t.name}
              className={`vm-thread ${now.last?.thread === i ? 'last' : ''}`}
              style={{ ['--cell' as string]: hue(i) }}
              aria-label={t.name}
            >
              <header>
                <strong>{t.name}</strong>
                <span
                  className={`tag ${reg === 'critical' ? 'warn' : th.status === 'done' ? 'good' : th.status === 'blocked' ? 'bad' : ''}`}
                >
                  {th.status === 'blocked'
                    ? `waits: ${th.on}`
                    : th.status === 'done'
                      ? 'finished'
                      : reg === 'critical'
                        ? 'in critical section'
                        : reg}
                </span>
              </header>
              <ol start={from + 1}>
                {t.program.slice(from, from + 9).map((ins, k) => (
                  <li
                    key={from + k}
                    className={`${from + k === cur && th.status !== 'done' ? 'now' : ''} ${ins.region}`}
                  >
                    <code>{ins.text}</code>
                  </li>
                ))}
              </ol>
              <footer>
                <span className="mono small">
                  {Object.entries(th.regs)
                    .map(([k, v]) => `${k} = ${v}`)
                    .join(', ') || 'no registers yet'}
                </span>
                <Button
                  small
                  kind="primary"
                  disabled={!ok.includes(i) || end !== null}
                  onClick={() => step(i)}
                >
                  Run one instruction
                </Button>
              </footer>
            </section>
          );
        })}
      </div>
      <div className="cols">
        <Panel title="Shared state">
          <dl className="pairs mono">
            {Object.entries(now.shared).map(([k, v]) => (
              <Pair key={k} k={k} v={v} />
            ))}
            {Object.values(now.mutexes).map((m) => (
              <Pair
                key={m.name}
                k={`mutex ${m.name}`}
                v={`${m.owner === null ? 'free' : `held by ${problem.threads[m.owner].name}`}${m.waiters.length ? `; queue: ${m.waiters.map((w) => problem.threads[w].name).join(', ')}` : ''}`}
              />
            ))}
            {Object.values(now.semaphores).map((x) => (
              <Pair
                key={x.name}
                k={`semaphore ${x.name}`}
                v={`${x.value}${x.waiters.length ? `; queue: ${x.waiters.map((w) => problem.threads[w].name).join(', ')}` : ''}`}
              />
            ))}
            {Object.entries(now.conditions).map(([k, w]) => (
              <Pair
                key={k}
                k={`condition ${k}`}
                v={
                  w.length
                    ? `waiting: ${w.map((x) => problem.threads[x].name).join(', ')}`
                    : 'nobody waits'
                }
              />
            ))}
          </dl>
          <p className="small muted">
            Schedule so far:{' '}
            {states
              .slice(1, s.index + 1)
              .slice(-24)
              .map((x) =>
                problem.threads[x.last!.thread].name.replace(/[a-z]+ /, ''),
              )
              .join(' ') || 'nothing has run'}
          </p>
          <p className="small muted">
            Longest delay: one thread sat through{' '}
            {plural(Math.max(...now.threads.map((t) => t.waited)), 'step')}{' '}
            taken by others.
          </p>
        </Panel>
        <Panel title="Every possible interleaving">
          <p className="muted">
            A few lucky runs prove nothing. This searches all reachable states,
            up to a limit of 40,000.
          </p>
          <div>
            <Button
              disabled={search === 'busy'}
              onClick={() => {
                setFound({ p: problem, r: 'busy' });
                setTimeout(
                  () => setFound({ p: problem, r: explore(problem, 40_000) }),
                  30,
                );
              }}
            >
              {search === 'busy' ? 'Searching…' : 'Search all interleavings'}
            </Button>
          </div>
          {search && search !== 'busy' && (
            <>
              <p
                className={`note ${search.violation || search.deadlock || search.livelock || wrong ? 'bad' : search.complete ? 'good' : 'warn'}`}
              >
                {plural(search.states, 'state')} examined
                {search.complete
                  ? ', which is all of them'
                  : '. The limit was reached, so this is not a proof'}
                .{' '}
                {search.violation
                  ? search.violation.message
                  : search.complete
                    ? 'No invariant is ever broken'
                    : 'No broken invariant was found'}
                ;{' '}
                {search.deadlock
                  ? 'a deadlock is reachable'
                  : search.complete
                    ? 'no deadlock is reachable'
                    : 'no deadlock was found'}
                .
                {search.livelock &&
                  ' There is also a livelock: the threads keep running, but whatever the schedule, they can never finish.'}
                {wrong && ' But some schedules end with the wrong result.'}
              </p>
              {search.outcomes.length > 0 && (
                <ul className="plain mono small">
                  {search.outcomes.map((o) => (
                    <li key={o.outcome}>
                      {o.outcome}
                      {o.schedules !== null &&
                        `: ${o.schedules.toLocaleString('en')} schedule${o.schedules === 1n ? '' : 's'}`}
                      {problem.expected && o.outcome !== problem.expected && (
                        <span className="bad-text"> wrong</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <div className="row">
                {search.violation && (
                  <Button
                    onClick={() =>
                      play(
                        runVm(problem, {
                          kind: 'script',
                          order: search.violation!.schedule,
                        }),
                      )
                    }
                  >
                    Replay the shortest violation
                  </Button>
                )}
                {search.deadlock && (
                  <Button
                    onClick={() =>
                      play(
                        runVm(problem, {
                          kind: 'script',
                          order: search.deadlock!.schedule,
                        }),
                      )
                    }
                  >
                    Replay the shortest deadlock
                  </Button>
                )}
                {search.livelock && (
                  <Button
                    onClick={() =>
                      play(
                        runVm(
                          problem,
                          { kind: 'script', order: search.livelock!.schedule },
                          search.livelock!.schedule.length + 12,
                        ),
                      )
                    }
                  >
                    Replay the shortest livelock
                  </Button>
                )}
              </div>
            </>
          )}
        </Panel>
      </div>
    </>
  );
}

const Pair = ({ k, v }: { k: string; v: ReactNode }) => (
  <>
    <dt>{k}</dt>
    <dd>{v}</dd>
  </>
);
