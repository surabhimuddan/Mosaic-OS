import { useEffect, useRef } from 'react';
import { Bell, Pause, Play, ScanLine, SkipForward } from 'lucide-react';
import { call, useKernel, useView } from '../stores/kernel';
import { setPrefs, usePrefs } from '../stores/prefs';
import { useUi } from '../stores/ui';
import {
  focusWindow,
  focused,
  minimizeWindow,
  useWindows,
} from '../stores/windows';
import { pct, procColor } from '../ui/format';
import { step, togglePlay } from './Desktop';
import { Logo, PixelIcon } from './PixelIcon';
import { openApp } from './controller';
import { APPS, appById } from './registry';

const SPEEDS = [0.25, 0.5, 1, 2, 5, 10, 0];

export function Taskbar({ compact }: { compact: boolean }) {
  const windows = useWindows((s) => s.windows);
  const xray = useUi((s) => s.xray);
  const unread = useUi((s) => s.history.length);
  const speed = usePrefs((p) => p.speed);
  const playing = useKernel((s) => s.playing);
  const load = useKernel(
    (s) =>
      s.samples.slice(-5).reduce((a, x) => a + x.cpu, 0) /
      Math.max(1, Math.min(5, s.samples.length)),
  );
  const view = useView();
  const top = focused(windows);
  const pinned = APPS.filter(
    (a) => a.dock && !windows.some((w) => w.app === a.id),
  );
  const dock = useRef<HTMLElement>(null);
  useEffect(() => {
    void dock.current
      ?.querySelector('.active')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [top?.id]);
  return (
    <footer className="taskbar">
      <button
        type="button"
        className="tb brand-btn"
        aria-label="Open the launcher"
        title="Launcher (Ctrl+Space)"
        aria-haspopup="dialog"
        onClick={() => useUi.setState((s) => ({ launcher: !s.launcher }))}
      >
        <Logo size={24} />
      </button>
      <nav ref={dock} className="dock" aria-label="Apps">
        {windows.map((w) => (
          <button
            key={w.id}
            type="button"
            className={`tb dock-item open ${top?.id === w.id ? 'active' : ''}`}
            style={{ ['--proc' as string]: procColor(w.pid) }}
            aria-label={`${w.title}${w.minimized ? ', minimised' : ''}`}
            title={w.title}
            onClick={() =>
              top?.id === w.id ? minimizeWindow(w.id) : focusWindow(w.id)
            }
          >
            <PixelIcon name={appById(w.app).id} size={24} />
          </button>
        ))}
        {!compact &&
          pinned.map((a) => (
            <button
              key={a.id}
              type="button"
              className="tb dock-item"
              aria-label={`Open ${a.title}`}
              title={a.title}
              onClick={() => openApp(a.id)}
            >
              <PixelIcon name={a.id} size={24} />
            </button>
          ))}
      </nav>
      <div className="transport" role="group" aria-label="Simulation">
        <button
          type="button"
          className="tb"
          aria-label={playing ? 'Pause the simulation' : 'Run the simulation'}
          title={playing ? 'Pause (Alt+P)' : 'Run (Alt+P)'}
          onClick={togglePlay}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button
          type="button"
          className="tb"
          aria-label="Step one event"
          title="Step one event (Alt+S)"
          onClick={() => step('stepEvent')}
        >
          <SkipForward size={16} />
        </button>
        {!compact && (
          <select
            aria-label="Simulation speed"
            title="Simulation speed"
            value={speed}
            onChange={(e) => {
              const v = Number(e.target.value);
              setPrefs({ speed: v });
              void call('speed', { speed: v }).catch(() => undefined);
            }}
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s ? `${s}×` : 'max'}
              </option>
            ))}
          </select>
        )}
      </div>
      {!compact && (
        <button
          type="button"
          className="tb meter"
          title="Simulated CPU utilisation. Open the System Monitor"
          onClick={() => openApp('monitor')}
        >
          <span className="mono">CPU {pct(load, 0)}</span>
          <i>
            <b style={{ transform: `scaleX(${Math.min(1, load)})` }} />
          </i>
        </button>
      )}
      <div
        className="clock mono"
        title="Virtual time: milliseconds on the simulated machine"
      >
        {(view?.now ?? 0).toLocaleString('en')} ms
      </div>
      <button
        type="button"
        className={`tb xray-btn ${xray ? 'on' : ''}`}
        aria-pressed={xray}
        title="X-Ray Mode (Alt+X)"
        onClick={() => useUi.setState({ xray: !xray })}
      >
        <ScanLine size={16} /> <span>X-Ray</span>
      </button>
      <button
        type="button"
        className="tb"
        aria-label={`Notifications, ${unread}`}
        title="Notifications"
        onClick={() => useUi.setState((s) => ({ notices: !s.notices }))}
      >
        <Bell size={16} />
      </button>
    </footer>
  );
}
