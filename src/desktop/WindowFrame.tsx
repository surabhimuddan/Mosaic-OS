import { Maximize2, Minimize2, Minus, X } from 'lucide-react';
import {
  Component,
  memo,
  useCallback,
  useEffect,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { Instr } from '../kernel/core/types';
import { useKernel } from '../stores/kernel';
import {
  MIN_H,
  MIN_W,
  focusWindow,
  minimizeWindow,
  setGeometry,
  toggleMaximize,
  type Win,
} from '../stores/windows';
import { procColor } from '../ui/format';
import { PixelIcon } from './PixelIcon';
import { REPORT_FORM } from '../apps/report/form';
import { act, closeWindow, openApp } from './controller';
import { LoadError } from './deferred';
import { appById } from './registry';

class AppBoundary extends Component<
  { children: ReactNode; title: string },
  { error: Error | null }
> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(e: Error) {
    return { error: e };
  }
  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (error instanceof LoadError)
      return (
        <div className="page" role="alert">
          <h2>{this.props.title} could not be loaded</h2>
          <p className="muted">
            MOSAIC was probably updated while this tab was open, or you are
            offline. Reload the page to get the new version. Your saved files
            stay.
          </p>
          <div className="row">
            <button
              type="button"
              className="btn primary"
              onClick={() => location.reload()}
            >
              Reload
            </button>
          </div>
        </div>
      );
    return (
      <div className="page" role="alert">
        <h2>{this.props.title} stopped working</h2>
        <p className="muted">{error.message}</p>
        <div className="row">
          <button
            type="button"
            className="btn"
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </button>
          {REPORT_FORM && (
            <button
              type="button"
              className="btn"
              onClick={() =>
                openApp('report', {
                  app: this.props.title,
                  error: error.message,
                })
              }
            >
              Report this
            </button>
          )}
        </div>
      </div>
    );
  }
}

// memo so dragging a window doesn't re-render the app inside
const AppHost = memo(function AppHost({
  id,
  app,
  pid,
  params,
}: {
  id: string;
  app: string;
  pid: number | null;
  params: Record<string, string>;
}) {
  const def = appById(app);
  const App = def.component;
  const onAct = useCallback(
    (label: string, work: Instr[]) => act(id, label, work),
    [id],
  );
  return (
    <AppBoundary title={def.title}>
      <App windowId={id} pid={pid} params={params} act={onAct} />
    </AppBoundary>
  );
});

type Edge = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

export const WindowFrame = memo(function WindowFrame({
  win,
  active,
  compact,
  scale,
  xray,
}: {
  win: Win;
  active: boolean;
  compact: boolean;
  scale: number;
  xray: boolean;
}) {
  const drag = useRef<{
    edge: Edge;
    px: number;
    py: number;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const root = useRef<HTMLElement>(null);
  const state = useKernel((s) =>
    xray
      ? (s.past?.view ?? s.live)?.processes.find((p) => p.pid === win.pid)
      : undefined,
  );
  const app = appById(win.app);
  const full = compact || win.maximized;

  useEffect(() => {
    if (active && !root.current?.contains(document.activeElement))
      root.current?.focus({ preventScroll: true });
  }, [active]);

  const start = (edge: Edge) => (e: PointerEvent) => {
    if (e.button !== 0 || full || (e.target as HTMLElement).closest('button'))
      return;
    drag.current = {
      edge,
      px: e.clientX,
      py: e.clientY,
      x: win.x,
      y: win.y,
      w: win.w,
      h: win.h,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.px) / scale;
    const dy = (e.clientY - d.py) / scale;
    if (d.edge === 'move')
      return setGeometry(win.id, { x: d.x + dx, y: d.y + dy });
    const g = { x: d.x, y: d.y, w: d.w, h: d.h };
    if (d.edge.includes('e')) g.w = Math.max(MIN_W, d.w + dx);
    if (d.edge.includes('s')) g.h = Math.max(MIN_H, d.h + dy);
    if (d.edge.includes('w')) {
      g.w = Math.max(MIN_W, d.w - dx);
      g.x = d.x + d.w - g.w;
    }
    if (d.edge.includes('n')) {
      // keep the bottom edge where it is
      g.h = Math.max(MIN_H, Math.min(d.h - dy, d.y + d.h));
      g.y = d.y + d.h - g.h;
    }
    setGeometry(win.id, g);
  };
  const end = () => (drag.current = null);

  // move and resize with the keyboard
  const onKey = (e: KeyboardEvent) => {
    if (!e.altKey || full || e.target !== e.currentTarget) return;
    const v = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (!v) return;
    e.preventDefault();
    const [dx, dy] = v.map((k) => k * 24);
    setGeometry(
      win.id,
      e.shiftKey
        ? { w: Math.max(MIN_W, win.w + dx), h: Math.max(MIN_H, win.h + dy) }
        : { x: win.x + dx, y: win.y + dy },
    );
  };

  return (
    <section
      ref={root}
      className={`window ${active ? 'active' : ''} ${full ? 'full' : ''}`}
      style={{
        ...(full
          ? {}
          : { left: win.x, top: win.y, width: win.w, height: win.h }),
        zIndex: win.z,
        display: win.minimized ? 'none' : undefined,
        ['--proc' as string]: procColor(win.pid),
      }}
      role="dialog"
      aria-label={win.title}
      tabIndex={-1}
      data-window={win.id}
      data-pid={win.pid ?? undefined}
      onPointerDown={() => focusWindow(win.id)}
      onFocus={() => focusWindow(win.id)}
      onKeyDown={onKey}
    >
      <header
        className="titlebar"
        onPointerDown={start('move')}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={(e) =>
          !compact &&
          !(e.target as HTMLElement).closest('button') &&
          toggleMaximize(win.id)
        }
      >
        <PixelIcon name={app.id} size={18} />
        <h2>{win.title}</h2>
        {win.pid !== null && (
          <span
            className="pid mono"
            title={`Simulated process ${app.process}, PID ${win.pid}`}
          >
            <i className="swatch" style={{ background: 'var(--proc)' }} />P
            {win.pid}
          </span>
        )}
        <span className="grow" />
        <button
          type="button"
          aria-label={`Minimise ${win.title}`}
          title="Minimise"
          onClick={() => minimizeWindow(win.id)}
        >
          <Minus size={15} />
        </button>
        {!compact && (
          <button
            type="button"
            aria-label={
              win.maximized ? `Restore ${win.title}` : `Maximise ${win.title}`
            }
            title={win.maximized ? 'Restore' : 'Maximise'}
            onClick={() => toggleMaximize(win.id)}
          >
            {win.maximized ? <Minimize2 size={14} /> : <Maximize2 size={13} />}
          </button>
        )}
        <button
          type="button"
          className="close"
          aria-label={`Close ${win.title}`}
          title="Close"
          onClick={() => closeWindow(win.id)}
        >
          <X size={16} />
        </button>
      </header>
      <div className="window-body">
        <AppHost id={win.id} app={win.app} pid={win.pid} params={win.params} />
      </div>
      {xray && (
        <div className="xtag mono" aria-hidden="true">
          <strong>
            P{win.pid ?? '?'} {app.process}
          </strong>
          {state && (
            <span>
              {state.state} · {state.resident}/{state.pages} frames
            </span>
          )}
        </div>
      )}
      {!full &&
        EDGES.map((edge) => (
          <span
            key={edge}
            className={`grip ${edge}`}
            onPointerDown={start(edge)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          />
        ))}
    </section>
  );
});
