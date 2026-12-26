import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { WaitReason } from '../../kernel/core/types';
import type { KernelView, ProcessView } from '../../kernel/debugging/View';
import { openApp } from '../../desktop/controller';
import { useHistory, useView } from '../../stores/kernel';
import { useWindows } from '../../stores/windows';
import { Button } from '../../ui/controls';
import { plural, procColor } from '../../ui/format';
import { instrText } from '../../ui/instr';
import {
  DiskTrack,
  EventList,
  FrameGrid,
  ProcChip,
  StateTag,
} from '../../ui/kernelViews';
import { storyFor } from './story';

const WAITS: Record<WaitReason, string> = {
  input: 'you (keyboard, mouse)',
  disk: 'the disk',
  'page-fault': 'a page from disk',
  'free-frame': 'a free frame',
  io: 'an I/O device',
  printer: 'the printer',
  sleep: 'a timer',
  mutex: 'a lock',
  semaphore: 'a semaphore',
  child: 'a child process',
  send: 'space in a channel',
  receive: 'a message',
};

export function XRay({
  focusPid,
  compact,
}: {
  focusPid: number | null;
  compact: boolean;
}) {
  const view = useView();
  const { log } = useHistory();
  const [picked, setPicked] = useState<number | null>(null);
  // follow the focused window unless a process was picked
  const [seen, setSeen] = useState(focusPid);
  if (seen !== focusPid) {
    setSeen(focusPid);
    setPicked(null);
  }
  const pid = picked ?? focusPid;
  const proc = view?.processes.find((p) => p.pid === pid) ?? null;
  const story = useMemo(() => (pid ? storyFor(log, pid) : []), [log, pid]);
  if (!view) return null;
  return (
    <>
      <aside className="xr-side" aria-label="X-Ray: selected process">
        {proc ? (
          <>
            <ProcessCard view={view} proc={proc} />
            <h3 className="xr-heading">What the kernel just did for it</h3>
            <div className="xr-scroll">
              <EventList
                events={story}
                config={view.config}
                origin={story[0]?.time ?? 0}
                emptyText="Its earlier events have left the log."
              />
            </div>
          </>
        ) : (
          <div className="empty stack">
            <p>
              Open an app, or select any process below, to follow what the
              kernel does for it.
            </p>
            <div>
              <Button
                kind="primary"
                onClick={() => openApp('editor', { path: '/home/welcome.txt' })}
              >
                Open the Text Editor
              </Button>
            </div>
          </div>
        )}
      </aside>
      <section className="xr-room" aria-label="X-Ray: machine room">
        <CpuBay view={view} pick={setPicked} />
        <QueueBay view={view} pick={setPicked} />
        <div className="bay">
          <h3>
            Memory{' '}
            <small>
              {view.frames.filter((f) => f.pid === null && !f.kernel).length}{' '}
              frames free
            </small>
          </h3>
          <div className="xr-scroll">
            <FrameGrid
              view={view}
              focusPid={pid}
              onPick={setPicked}
              size={27}
            />
          </div>
          <p className="small muted">
            Cells read process·page. {plural(view.counters.pageFaults, 'fault')}{' '}
            in {view.counters.memoryRefs} references.
          </p>
        </div>
        <StorageBay view={view} pick={setPicked} />
      </section>
      {!compact && <Wires view={view} focusPid={pid} />}
    </>
  );
}

function ProcessCard({ view, proc }: { view: KernelView; proc: ProcessView }) {
  const t = proc.threads[0];
  const table = view.tables.find((x) => x.pid === proc.pid)?.entries ?? [];
  const running = view.cpus.find(
    (c) =>
      c.tid !== null &&
      proc.threads.some((x) => x.tid === c.tid) &&
      c.phase === 'run',
  );
  const files = proc.openFiles.map((f) => f.path).join(', ');
  return (
    <div
      className="xr-card"
      style={{ ['--proc' as string]: procColor(proc.pid) }}
    >
      <div className="row spread">
        <h2>
          P{proc.pid} {proc.name}
        </h2>
        <StateTag state={proc.state} />
      </div>
      <dl className="pairs">
        <dt>Now</dt>
        <dd className="mono">
          {proc.state === 'TERMINATED'
            ? proc.terminationReason
            : t.wait
              ? `waits for ${WAITS[t.wait.reason]}`
              : instrText(t.upcoming[0])}
        </dd>
        <dt>Program counter</dt>
        <dd className="mono">
          {t.pc} {running ? `on CPU ${running.id}, ${running.mode} mode` : ''}
        </dd>
        <dt>Time</dt>
        <dd className="mono">
          {proc.cpu} ms CPU, {proc.waiting} ms ready, {proc.blocked} ms blocked
        </dd>
        <dt>Page table</dt>
        <dd className="cells">
          {table.map((e, i) => (
            <span
              key={i}
              className={`pte ${e.present ? 'in' : ''}`}
              title={
                e.present
                  ? `Page ${i} is in frame ${e.frame}${e.dirty ? ' and modified' : ''}`
                  : `Page ${i} is on disk, slot ${e.slot}`
              }
            >
              {i}→{e.present ? e.frame : 'disk'}
            </span>
          ))}
          {!table.length && '–'}
        </dd>
        {files && (
          <>
            <dt>Open files</dt>
            <dd className="mono">{files}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

function CpuBay({
  view,
  pick,
}: {
  view: KernelView;
  pick: (pid: number) => void;
}) {
  return (
    <div className="bay">
      <h3>
        Processor{' '}
        <small>
          {view.config.scheduler === 'rr'
            ? `round robin, ${view.config.quantum} ms quantum`
            : view.config.scheduler}
        </small>
      </h3>
      {view.cpus.map((c) => {
        const p = view.processes.find((x) =>
          x.threads.some((t) => t.tid === c.tid),
        );
        const t = p?.threads.find((x) => x.tid === c.tid);
        return (
          <div
            key={c.id}
            className={`core ${c.phase}`}
            style={{ ['--proc' as string]: procColor(p?.pid) }}
          >
            {c.phase === 'run' && p && t ? (
              <>
                <ProcChip
                  pid={p.pid}
                  name={p.name}
                  onClick={() => pick(p.pid)}
                />
                <span className="mono">{instrText(t.upcoming[0])}</span>
                <span className="small muted">
                  {c.mode} mode, {t.burstRemaining} ms of burst left
                </span>
              </>
            ) : c.phase === 'switch' ? (
              <>
                <strong>Context switch</strong>
                <span className="small muted">
                  Saving one control block, loading{' '}
                  {p ? `P${p.pid}’s` : 'the next'}
                </span>
              </>
            ) : (
              <>
                <strong>Idle</strong>
                <span className="small muted">Nothing is ready to run.</span>
              </>
            )}
          </div>
        );
      })}
      <p className="small muted mono">
        {plural(view.counters.contextSwitches, 'switch', 'switches')},{' '}
        {plural(view.counters.syscalls, 'system call')},{' '}
        {plural(view.counters.interrupts, 'interrupt')}
      </p>
    </div>
  );
}

function QueueBay({
  view,
  pick,
}: {
  view: KernelView;
  pick: (pid: number) => void;
}) {
  const waiting = view.processes.filter(
    (p) => p.state === 'WAITING' || p.state.startsWith('SUSPENDED'),
  );
  const groups = new Map<string, ProcessView[]>();
  for (const p of waiting) {
    const why = p.state.startsWith('SUSPENDED')
      ? 'the user to resume it'
      : WAITS[p.threads.find((t) => t.wait)?.wait?.reason ?? 'input'];
    groups.set(why, [...(groups.get(why) ?? []), p]);
  }
  return (
    <div className="bay">
      <h3>
        Queues <small>{plural(view.ready.length, 'thread')} ready</small>
      </h3>
      <div className="xr-scroll stack tight">
        <div className="queue ready">
          <span className="small muted">Ready, next first</span>
          {view.ready.map((r) => (
            <ProcChip
              key={r.tid}
              pid={r.pid}
              name={r.name.replace(` (P${r.pid})`, '')}
              detail={r.detail}
              onClick={() => pick(r.pid)}
            />
          ))}
          {!view.ready.length && <span className="small muted">Empty.</span>}
        </div>
        {/* long waits first, so the short ones don't make them jump */}
        {[...groups]
          .sort(
            ([x], [y]) =>
              Number(y === WAITS.input) - Number(x === WAITS.input) ||
              (x < y ? -1 : 1),
          )
          .map(([why, ps]) => (
            <div className="queue" key={why}>
              <span className="small muted">Waiting for {why}</span>
              {ps.map((p) => (
                <ProcChip
                  key={p.pid}
                  pid={p.pid}
                  name={p.name}
                  onClick={() => pick(p.pid)}
                />
              ))}
            </div>
          ))}
      </div>
    </div>
  );
}

function StorageBay({
  view,
  pick,
}: {
  view: KernelView;
  pick: (pid: number) => void;
}) {
  const { current, queue } = view.disk;
  const held = view.mutexes.filter((m) => m.owner !== null);
  const owner = (tid: number | null) =>
    view.processes.find((p) => p.threads.some((t) => t.tid === tid));
  return (
    <div className="bay">
      <h3>
        Disk <small>{view.config.diskAlgorithm.toUpperCase()}</small>
      </h3>
      <DiskTrack view={view} />
      <p className="small">
        {current ? (
          <>
            {current.write ? 'Writing' : 'Reading'} {current.label} at cylinder{' '}
            <span className="mono">{current.cylinder}</span>, done at{' '}
            <span className="mono">{current.finishAt} ms</span>.
          </>
        ) : (
          <span className="muted">
            Head parked at cylinder {view.disk.head}.
          </span>
        )}{' '}
        {queue.length > 0 && `${plural(queue.length, 'request')} behind it.`}
      </p>
      <p className="small muted">
        File system: {view.fs.usedBlocks} of {view.fs.totalBlocks} blocks,{' '}
        {view.config.fileAllocation} allocation.
      </p>
      <h3>Locks</h3>
      <div className="xr-scroll stack tight">
        {view.deadlock && (
          <p className="note bad small">
            Deadlock: {view.deadlock.join(' → ')}
          </p>
        )}
        {held.map((m) => {
          const o = owner(m.owner);
          return (
            <div className="queue" key={m.name}>
              <span className="mono small">{m.name}</span>
              {o && (
                <ProcChip
                  pid={o.pid}
                  name={o.name}
                  onClick={() => pick(o.pid)}
                />
              )}
              {m.waiters.length > 0 && (
                <span className="small muted">
                  {plural(m.waiters.length, 'waiter')}
                </span>
              )}
            </div>
          );
        })}
        {!held.length && <p className="small muted">No lock is held.</p>}
      </div>
    </div>
  );
}

function Wires({
  view,
  focusPid,
}: {
  view: KernelView;
  focusPid: number | null;
}) {
  const windows = useWindows((s) => s.windows);
  const [paths, setPaths] = useState<
    { pid: number; d: string; x: number; y: number; x2: number; y2: number }[]
  >([]);
  const [settled, setSettled] = useState(0);
  // keep measuring while the desktop slides, a paused machine sends no updates
  useEffect(() => {
    const again = () => setSettled((n) => n + 1);
    const stage = document.querySelector('.stage');
    stage?.addEventListener('transitionend', again);
    window.addEventListener('resize', again);
    return () => {
      stage?.removeEventListener('transitionend', again);
      window.removeEventListener('resize', again);
    };
  }, []);
  useLayoutEffect(() => {
    const stage = document.querySelector('.stage')?.getBoundingClientRect();
    if (!stage) return;
    const out: typeof paths = [];
    const open = windows.filter((w) => !w.minimized && w.pid !== null);
    open.forEach((w, i) => {
      const from = document
        .querySelector(`[data-window="${w.id}"]`)
        ?.getBoundingClientRect();
      const to = document
        .querySelector(`.xr-room [data-proc="${w.pid}"]`)
        ?.getBoundingClientRect();
      const bay = document
        .querySelector(`.xr-room [data-proc="${w.pid}"]`)
        ?.closest('.bay')
        ?.getBoundingClientRect();
      if (!from || !to || !bay) return;
      const x1 = Math.round(
        Math.max(
          stage.left + 20,
          Math.min(
            from.left + from.width / 2 + (i - open.length / 2) * 12,
            stage.right - 20,
          ),
        ),
      );
      const x2 = Math.round(to.left + 14 + (i % 3) * 5);
      const mid = Math.round(stage.bottom + 6 + (i % 5) * 4);
      out.push({
        pid: w.pid!,
        x: x1,
        y: stage.bottom,
        d: `M${x1},${stage.bottom - 4}V${mid}H${x2}V${Math.round(bay.top)}`,
        x2,
        y2: Math.round(bay.top),
      });
    });
    setPaths((old) =>
      old.length === out.length &&
      old.every((p, i) => p.d === out[i].d && p.pid === out[i].pid)
        ? old
        : out,
    );
  }, [view, windows, settled]);
  return (
    <svg className="wires" aria-hidden="true">
      {paths.map((p) => (
        <g
          key={p.pid}
          opacity={focusPid === null || p.pid === focusPid ? 1 : 0.4}
        >
          <path
            d={p.d}
            stroke={procColor(p.pid)}
            strokeWidth={p.pid === focusPid ? 3 : 2}
            fill="none"
          />
          <rect
            x={p.x - 4}
            y={p.y - 8}
            width={8}
            height={6}
            fill={procColor(p.pid)}
          />
          <rect
            x={p.x2 - 5}
            y={p.y2 - 3}
            width={10}
            height={6}
            fill={procColor(p.pid)}
          />
        </g>
      ))}
    </svg>
  );
}
