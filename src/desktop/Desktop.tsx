import { useLayoutEffect, useRef, useState } from 'react';
import { XRay } from '../features/xray/XRay';
import { call, returnToLive, useKernel } from '../stores/kernel';
import { prefersReducedMotion, setPrefs, usePrefs } from '../stores/prefs';
import { useUi } from '../stores/ui';
import { cycleFocus, focused, minimizeWindow, setArea, useWindows } from '../stores/windows';
import { Button } from '../ui/controls';
import { Launcher } from './Launcher';
import { Dialog, NoticeCentre, Toasts } from './Notices';
import { PixelIcon } from './PixelIcon';
import { Taskbar } from './Taskbar';
import { Wallpaper } from './Wallpaper';
import { WindowFrame } from './WindowFrame';
import { branchFrom, closeWindow, openApp, reboot } from './controller';
import { APPS } from './registry';
import { useCompact } from './useCompact';

/** Share of the screen the desktop keeps when X-Ray lifts it. */
const LIFT = 0.56;

export const togglePlay = () => {
  returnToLive();
  void call('play', { playing: !useKernel.getState().playing }).catch(() => undefined);
};
/** Stepping always moves the live machine, so stop looking at the past first. */
export const step = (what: 'stepEvent' | 'stepInstruction') => {
  returnToLive();
  void call(what, {}).catch(() => undefined);
};

function useShortcuts() {
  // A layout effect, so that the desktop is never visible without listening. On a slow computer an
  // ordinary effect came hundreds of milliseconds later, and keys pressed until then were lost.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && e.code === 'Space') {
        e.preventDefault();
        return useUi.setState((s) => ({ launcher: !s.launcher }));
      }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const top = focused(useWindows.getState().windows);
      const run: Record<string, () => void> = {
        KeyX: () => useUi.setState((s) => ({ xray: !s.xray })),
        KeyT: () => openApp('terminal'),
        KeyW: () => top && closeWindow(top.id),
        KeyM: () => top && minimizeWindow(top.id),
        Backquote: cycleFocus,
        KeyP: togglePlay,
        KeyS: () => step('stepEvent'),
        KeyI: () => step('stepInstruction'),
      };
      if (!run[e.code]) return;
      e.preventDefault();
      run[e.code]();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function Desktop() {
  const { theme, motion, welcomed } = usePrefs();
  const xray = useUi((s) => s.xray);
  const windows = useWindows((s) => s.windows);
  const past = useKernel((s) => s.past);
  const panic = useKernel((s) => s.panic);
  const compact = useCompact();
  const stage = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  useShortcuts();

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    // offset sizes ignore the X-Ray transform, so windows keep their layout while the desktop is lifted.
    const read = () => el.offsetWidth && setArea({ w: el.offsetWidth, h: el.offsetHeight });
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const top = focused(windows);
  const lifted = xray && !compact;
  return (
    <div
      className={`os ${xray ? 'xray' : ''} ${compact ? 'compact' : ''}`}
      style={{ ['--lift' as string]: LIFT }}
    >
      <main
        className="stage"
        ref={stage}
        aria-label="Desktop"
        onPointerDown={(e) => e.target === e.currentTarget && setSelected(null)}
      >
        <Wallpaper theme={theme} animated={!prefersReducedMotion(motion)} />
        <nav className="icons" aria-label="Desktop icons">
          {APPS.filter((a) => a.desktop).map((a) => (
            <button
              key={a.id}
              type="button"
              className={`desk-icon ${selected === a.id ? 'on' : ''}`}
              title={a.description}
              onClick={(e) => (compact || e.detail === 0 ? openApp(a.id) : setSelected(a.id))}
              onDoubleClick={() => openApp(a.id)}
            >
              <PixelIcon name={a.id} size={40} />
              <span>{a.title}</span>
            </button>
          ))}
        </nav>
        {!welcomed && <Welcome />}
        {windows.map((w) => (
          <WindowFrame
            key={w.id}
            win={w}
            active={top?.id === w.id}
            compact={compact}
            scale={lifted ? LIFT : 1}
            xray={xray}
          />
        ))}
      </main>
      {xray && <XRay focusPid={top?.pid ?? null} compact={compact} />}
      {past && (
        <div className="banner past" role="status">
          <strong>Viewing the past</strong>
          <span className="mono">
            t = {past.view.now} ms, step {past.view.step}
          </span>
          <Button small kind="primary" onClick={returnToLive}>
            Return to live
          </Button>
          <Button small onClick={() => branchFrom(past.view.step)}>
            Branch from here
          </Button>
        </div>
      )}
      {panic && (
        <div className="banner bad" role="alert">
          <strong>Kernel panic</strong>
          <span>{panic}</span>
          <Button small onClick={reboot}>
            Reboot
          </Button>
        </div>
      )}
      <Taskbar compact={compact} />
      <Launcher />
      <NoticeCentre />
      <Toasts />
      <Dialog />
    </div>
  );
}

function Welcome() {
  const done = (then?: () => void) => {
    setPrefs({ welcomed: true });
    then?.();
  };
  return (
    <aside className="welcome" aria-label="Welcome">
      <h2 className="brand">Hello. This desktop has a glass floor.</h2>
      <p>
        Every window here is a process on a simulated machine, with its own memory, system calls and place in
        the scheduler’s queue. Nothing touches your real computer.
      </p>
      <div className="row">
        <Button
          kind="primary"
          onClick={() =>
            done(() => {
              openApp('editor', { path: '/home/welcome.txt' });
              useUi.setState({ xray: true });
            })
          }
        >
          Look beneath
        </Button>
        <Button onClick={() => done(() => openApp('guide'))}>Start the guided labs</Button>
        <Button kind="quiet" onClick={() => done()}>
          Explore on my own
        </Button>
      </div>
    </aside>
  );
}
