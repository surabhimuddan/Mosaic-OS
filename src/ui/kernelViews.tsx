import { HelpCircle } from 'lucide-react';
import { useMemo, useState, type MouseEvent, type PointerEvent } from 'react';
import type { LogEvent } from '../kernel/core/EventTypes';
import type { SystemConfig } from '../kernel/core/SystemConfig';
import type { ProcessState } from '../kernel/core/types';
import { EXPLAINABLE, explain } from '../kernel/debugging/Explain';
import type { KernelView, ProcessView } from '../kernel/debugging/View';
import { procColor } from './format';

const STATE_TONE: Partial<Record<ProcessState, string>> = {
  RUNNING: 'good',
  WAITING: 'warn',
  TERMINATED: '',
  SUSPENDED_READY: 'warn',
  SUSPENDED_WAITING: 'warn',
};

export const stateText = (s: ProcessState): string =>
  s.replace('_', ' ').toLowerCase();

export function StateTag({ state }: { state: ProcessState }) {
  return (
    <span className={`tag ${STATE_TONE[state] ?? ''}`}>{stateText(state)}</span>
  );
}

export function ProcChip({
  pid,
  name,
  detail,
  onClick,
  dim,
}: {
  pid: number;
  name: string;
  detail?: string;
  onClick?: () => void;
  dim?: boolean;
}) {
  // chips move so often that press and release land on different elements, so
  // react to the press
  const pick = onClick && {
    type: 'button' as const,
    onPointerDown: (e: PointerEvent) => e.button === 0 && onClick(),
    onClick: (e: MouseEvent) => e.detail === 0 && onClick(),
  };
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      className="proc-chip"
      data-proc={pid}
      style={{ ['--proc' as string]: procColor(pid), opacity: dim ? 0.45 : 1 }}
      {...pick}
      title={detail ? `${name}: ${detail}` : name}
    >
      <i />
      <b>
        P{pid} {name}
      </b>
      {detail && <small>{detail}</small>}
    </Tag>
  );
}

export function FrameGrid({
  view,
  focusPid,
  onPick,
  size = 34,
}: {
  view: KernelView;
  focusPid?: number | null;
  onPick?: (pid: number) => void;
  size?: number;
}) {
  return (
    <div
      className="frame-grid"
      role="img"
      aria-label={`Physical memory: ${view.frames.filter((f) => f.pid !== null).length} of ${view.frames.length} frames in use`}
      style={{
        gridTemplateColumns: `repeat(auto-fill, minmax(${size}px, 1fr))`,
      }}
    >
      {view.frames.map((f) => {
        const p =
          f.pid === null ? null : view.processes.find((x) => x.pid === f.pid);
        const what = f.kernel
          ? 'kernel, never replaced'
          : f.pid === null
            ? 'free'
            : `P${f.pid} ${p?.name ?? ''}, page ${f.page}${f.dirty ? ', dirty' : ''}${f.busy ? ', disk transfer in progress' : ''}${f.pinnedBy !== null ? ', pinned' : ''}`;
        return (
          <span
            key={f.id}
            className={`frame ${f.kernel ? 'kernel' : f.pid === null ? 'free' : ''} ${f.busy ? 'busy' : ''} ${f.dirty ? 'dirty' : ''}`}
            style={{
              ['--proc' as string]: procColor(f.pid),
              opacity:
                focusPid && f.pid !== null && f.pid !== focusPid ? 0.4 : 1,
              height: size,
            }}
            title={`Frame ${f.id}: ${what}`}
            onPointerDown={(e) =>
              e.button === 0 && f.pid !== null && onPick?.(f.pid)
            }
          >
            {f.kernel ? 'K' : f.pid === null ? '' : `${f.pid}·${f.page}`}
          </span>
        );
      })}
    </div>
  );
}

export function DiskTrack({ view }: { view: KernelView }) {
  const { disk, config } = view;
  const at = (c: number) => `${(100 * c) / Math.max(1, config.cylinders - 1)}%`;
  return (
    <div
      className="disk-track"
      role="img"
      aria-label={`Disk head at cylinder ${disk.head}, ${disk.queue.length} requests queued`}
    >
      <i className="rail" />
      {disk.queue.map((q) => (
        <i
          key={q.id}
          className="req"
          style={{ left: at(q.cylinder), background: procColor(q.pid) }}
          title={`Cylinder ${q.cylinder}: ${q.label}`}
        />
      ))}
      {disk.current && (
        <i
          className="req now"
          style={{
            left: at(disk.current.cylinder),
            background: procColor(disk.current.pid),
          }}
          title={`Serving cylinder ${disk.current.cylinder}: ${disk.current.label}`}
        />
      )}
      <i
        className="head"
        style={{ left: at(disk.current?.cylinder ?? disk.head) }}
      />
      <span className="mono small">0</span>
      <span className="mono small end">{config.cylinders - 1}</span>
    </div>
  );
}

export function Why({
  event,
  config,
}: {
  event: LogEvent;
  config: SystemConfig;
}) {
  const x = useMemo(() => explain(event, config), [event, config]);
  return (
    <article className="why">
      <h3>{x.question}</h3>
      <p className="small muted">{x.observed}</p>
      <p>
        <strong>Rule.</strong> {x.algorithm}
      </p>
      {x.state.length > 0 && (
        <table>
          <tbody>
            {x.state.map((s, i) => (
              <tr key={i}>
                <th scope="row">{s.label}</th>
                <td className="mono">{s.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {x.calculation && <pre className="formula">{x.calculation}</pre>}
      <p>
        <strong>Reason.</strong> {x.reason}
      </p>
      <p>
        <strong>What follows.</strong> {x.consequence}
      </p>
      <p>
        <strong>Try it.</strong> {x.experiment}
      </p>
    </article>
  );
}

export const typeText = (t: string): string =>
  t.replaceAll('_', ' ').toLowerCase();

export function EventList({
  events,
  config,
  origin = 0,
  emptyText = 'No events yet.',
}: {
  events: LogEvent[];
  config: SystemConfig;
  origin?: number;
  emptyText?: string;
}) {
  const [open, setOpen] = useState<number | null>(null);
  if (!events.length) return <p className="empty">{emptyText}</p>;
  return (
    <ol className="events">
      {events.map((e) => (
        <li
          key={e.seq}
          className={open === e.seq ? 'open' : ''}
          style={{ ['--proc' as string]: procColor(e.pid) }}
        >
          <button
            type="button"
            aria-expanded={open === e.seq}
            onClick={() => setOpen(open === e.seq ? null : e.seq)}
          >
            <span className="mono when">+{e.time - origin}</span>
            <span className="grow">{e.message}</span>
            {EXPLAINABLE.has(e.type) && (
              <HelpCircle size={14} aria-label="Explain" />
            )}
          </button>
          {open === e.seq && <Why event={e} config={config} />}
        </li>
      ))}
    </ol>
  );
}

export function PageTable({
  view,
  proc,
}: {
  view: KernelView;
  proc: ProcessView;
}) {
  const t = view.tables.find((x) => x.pid === proc.pid);
  if (!t?.entries.length)
    return <p className="muted small">This process has no pages.</p>;
  return (
    <div className="table-wrap">
      <table>
        <caption className="sr-only">Page table of P{proc.pid}</caption>
        <thead>
          <tr>
            {[
              'Page',
              'Present',
              'Frame',
              'Dirty',
              'Referenced',
              'Backing slot',
            ].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.entries.map((e, i) => (
            <tr key={i}>
              <td className="mono">{i}</td>
              <td>
                {e.present ? (
                  <span className="tag good">1</span>
                ) : (
                  <span className="tag">0</span>
                )}
              </td>
              <td className="mono">{e.frame ?? '–'}</td>
              <td className="mono">{e.dirty ? 1 : 0}</td>
              <td className="mono">{e.referenced ? 1 : 0}</td>
              <td className="mono">{e.slot}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
