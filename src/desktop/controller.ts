import type { Instr } from '../kernel/core/types';
import { plural } from '../kernel/core/text';
import type { SavedRun } from '../kernel/debugging/Session';
import { loadFiles, putRun, saveFiles, setAside } from '../storage/db';
import { call, command, returnToLive, sendInput, useKernel } from '../stores/kernel';
import { bootConfig, setPrefs, usePrefs } from '../stores/prefs';
import { confirm, notify, useUi } from '../stores/ui';
import {
  addWindow,
  dropWindow,
  focusWindow,
  setParams,
  setPid,
  useWindows,
  type Win,
} from '../stores/windows';
import { DEFAULT_FILES } from './defaultFiles';
import { appById, startupProgram } from './registry';

/**
 * Glue between windows and the simulated kernel. A window owns one process: opening spawns it,
 * closing terminates it, and killing the process closes the window.
 */

/** Files are written back to browser storage only for the user's own machine, never for a replayed run. */
let ownsDisk = false;
let savedVersion = -1;
/** Least time between two writes. The first change after a quiet moment is written at once. */
const SAVE_GAP = 600;
let lastSave = -Infinity;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let warnedUnsaved = false;

async function spawnFor(win: Win): Promise<void> {
  const app = appById(win.app);
  const pageSize = useKernel.getState().live?.config.pageSize ?? 1024;
  const r = await command({
    type: 'spawn',
    spec: {
      name: app.process,
      kind: 'app',
      priority: 4,
      pages: app.pages,
      program: startupProgram(app, pageSize),
    },
  });
  if (!r.ok) return notify(`${app.title} has no process`, r.error, 'warn');
  if (useWindows.getState().windows.some((w) => w.id === win.id)) setPid(win.id, r.pid!);
  else void command({ type: 'kill', pid: r.pid!, reason: 'window closed' });
}

export function openApp(id: string, params: Record<string, string> = {}): void {
  useUi.setState({ welcome: false });
  const app = appById(id);
  const existing = useWindows.getState().windows.filter((w) => w.app === id);
  const same = app.multiple
    ? existing.find((w) => params.path && w.params.path === params.path)
    : existing[0];
  if (same) {
    // Also when there are none, so that a report opened again does not keep the error of the last one.
    if (!app.multiple) setParams(same.id, params);
    return focusWindow(same.id);
  }
  void spawnFor(addWindow(id, params));
}

/** Windows with unsaved work register a question to ask before they close. */
const guards = new Map<string, () => string | null>();
export function guardWindow(id: string, question: () => string | null): () => void {
  guards.set(id, question);
  return () => void guards.delete(id);
}

export function closeWindow(id: string): void {
  const w = useWindows.getState().windows.find((x) => x.id === id);
  if (!w) return;
  const body = guards.get(id)?.();
  if (body)
    return confirm({
      title: `Close ${w.title}?`,
      body,
      confirm: 'Close without saving',
      danger: true,
      onConfirm: () => forceClose(id),
    });
  forceClose(id);
}

function forceClose(id: string): void {
  // Looked up again: while the question was open, a reboot may have given the window another process.
  const pid = useWindows.getState().windows.find((x) => x.id === id)?.pid ?? null;
  dropWindow(id);
  if (pid !== null) void command({ type: 'kill', pid, reason: 'window closed' });
}

export function act(windowId: string, label: string, work: Instr[]): void {
  const pid = useWindows.getState().windows.find((w) => w.id === windowId)?.pid;
  if (pid != null)
    void sendInput(pid, label, work).then((r) => {
      if (!r.ok) notify(`Could not ${label.slice(0, 60)}`, r.error, 'bad');
    });
}

/** After a reboot, restore or branch, windows reconnect to matching processes or get new ones. */
function reattach(): void {
  const live = useKernel.getState().live!;
  const free = live.processes.filter((p) => p.kind === 'app' && p.state !== 'TERMINATED');
  for (const w of useWindows.getState().windows) {
    const i = free.findIndex((p) => p.name === appById(w.app).process);
    if (i >= 0) setPid(w.id, free.splice(i, 1)[0].pid);
    else {
      setPid(w.id, null);
      void spawnFor(w);
    }
  }
}

function watchKernel(): () => void {
  let epoch = useKernel.getState().epoch;
  return useKernel.subscribe((s) => {
    if (!s.live) return;
    if (s.epoch !== epoch) {
      epoch = s.epoch;
      savedVersion = s.live.fs.version;
      reattach();
      return;
    }
    // A process that ended without its window (kill, segmentation fault) takes the window with it.
    for (const w of useWindows.getState().windows) {
      if (w.pid === null) continue;
      const p = s.live.processes.find((x) => x.pid === w.pid);
      if (p && p.state !== 'TERMINATED') continue;
      dropWindow(w.id);
      notify(
        `${w.title} was closed`,
        `P${w.pid}: ${p?.terminationReason ?? 'process no longer exists'}`,
        'warn',
      );
    }
    if (ownsDisk && s.live.fs.version !== savedVersion) {
      savedVersion = s.live.fs.version;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(persistFiles, Math.max(0, lastSave + SAVE_GAP - Date.now()));
    }
  });
}

async function persistFiles(): Promise<void> {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (!ownsDisk) return;
  lastSave = Date.now();
  if ((await saveFiles(await call('image', {}))) || warnedUnsaved) return;
  warnedUnsaved = true;
  notify(
    'Your files are not being kept',
    'This browser refuses to store data, as private windows often do. Files last until this page closes.',
    'warn',
  );
}

export async function bootMachine(): Promise<void> {
  if (ownsDisk && useKernel.getState().live) await persistFiles();
  ownsDisk = false;
  const stored = await loadFiles();
  const image = stored.image ?? DEFAULT_FILES;
  if (stored.damaged)
    notify(
      'Your saved files could not be read',
      'The example files were loaded instead. A copy of the old data is kept in this browser.',
      'bad',
    );
  let result: { lost: string[] };
  try {
    result = await call('boot', { config: bootConfig(), image });
  } catch (e) {
    // A configuration that cannot boot would otherwise lock the user out on every visit.
    if (!usePrefs.getState().config) throw e;
    notify(
      'The machine started with its default settings',
      `The saved ones do not work: ${(e as Error).message}`,
      'warn',
    );
    setPrefs({ config: null });
    result = await call('boot', { config: bootConfig(), image });
  }
  if (result.lost.length) {
    await setAside(image);
    notify(
      `${plural(result.lost.length, 'file')} could not be loaded`,
      `${result.lost.slice(0, 3).join('. ')}. A copy of all files is kept in this browser.`,
      'bad',
    );
  }
  ownsDisk = true;
  await call('speed', { speed: usePrefs.getState().speed });
  await call('play', { playing: true });
}

/** For buttons: a failed boot is reported, not thrown. */
export const reboot = () =>
  void bootMachine().catch((e: Error) => notify('The machine could not reboot', e.message, 'bad'));

export async function restoreRun(run: SavedRun): Promise<void> {
  await persistFiles();
  ownsDisk = false;
  const { exact } = await call('restore', { run });
  notify(
    exact ? `Replayed “${run.name}”` : `“${run.name}” replayed differently`,
    exact
      ? `Rebuilt ${run.step} events; the final state matches the saved fingerprint. Your own files return when you reboot.`
      : 'The final state does not match the saved fingerprint, so it was probably saved by another version.',
    exact ? 'good' : 'warn',
  );
}

export const branchFrom = (step: number) =>
  void branch(step).catch((e: Error) => notify('Cannot branch from here', e.message, 'bad'));

async function branch(step: number): Promise<void> {
  const saved = await putRun(await call('save', { name: `before branching at step ${step}` }));
  await persistFiles();
  ownsDisk = false;
  returnToLive();
  await call('branch', { step });
  notify(
    'Branched from the past',
    `The machine now continues from step ${step}. ${saved ? 'The original run was saved in the Kernel Inspector.' : 'This browser refused to store the original run.'}`,
    saved ? 'good' : 'warn',
  );
}

export const isScratchDisk = (): boolean => !ownsDisk;

/** Two tabs share one set of files, and the last change wins, which looks like lost work. Say so. */
function watchOtherTabs(): void {
  const forever = () => new Promise<never>(() => {});
  const name = 'mosaic-os-tab';
  void navigator.locks
    ?.request(name, { ifAvailable: true }, (lock) => {
      if (lock) return forever();
      notify(
        'MOSAIC OS is open in another tab',
        'Both tabs keep their files in the same place, so the last change wins. Use one tab at a time.',
        'warn',
      );
      void navigator.locks.request(name, forever).catch(() => {});
    })
    .catch(() => {});
}

export function startDesktop(): () => void {
  const stop = watchKernel();
  // A tab that is hidden may never come back, so do not leave a write waiting for its timer.
  const flush = () => {
    if (document.hidden && saveTimer !== undefined) void persistFiles();
  };
  document.addEventListener('visibilitychange', flush);
  watchOtherTabs();
  return () => {
    stop();
    document.removeEventListener('visibilitychange', flush);
  };
}
