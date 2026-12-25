import type { Instr } from '../kernel/core/types';
import type { SavedRun } from '../kernel/debugging/Session';
import { loadFiles, saveFiles } from '../storage/db';
import { call, command, returnToLive, sendInput, useKernel } from '../stores/kernel';
import { bootConfig, usePrefs } from '../stores/prefs';
import { confirm, notify } from '../stores/ui';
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
let saveTimer: ReturnType<typeof setTimeout> | undefined;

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
  const app = appById(id);
  const existing = useWindows.getState().windows.filter((w) => w.app === id);
  const same = app.multiple
    ? existing.find((w) => params.path && w.params.path === params.path)
    : existing[0];
  if (same) {
    if (Object.keys(params).length) setParams(same.id, params);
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
      onConfirm: () => forceClose(w),
    });
  forceClose(w);
}

function forceClose(w: Win): void {
  const { id } = w;
  dropWindow(id);
  if (w.pid !== null) void command({ type: 'kill', pid: w.pid, reason: 'window closed' });
}

export function act(windowId: string, label: string, work: Instr[]): void {
  const pid = useWindows.getState().windows.find((w) => w.id === windowId)?.pid;
  if (pid != null) void sendInput(pid, label, work);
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
      saveTimer = setTimeout(persistFiles, 600);
    }
  });
}

async function persistFiles(): Promise<void> {
  if (ownsDisk) await saveFiles(await call('image', {}));
}

export async function bootMachine(): Promise<void> {
  clearTimeout(saveTimer);
  if (ownsDisk && useKernel.getState().live) await persistFiles();
  ownsDisk = false;
  const image = (await loadFiles()) ?? DEFAULT_FILES;
  await call('boot', { config: bootConfig(), image });
  ownsDisk = true;
  await call('speed', { speed: usePrefs.getState().speed });
  await call('play', { playing: true });
}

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

export async function branchFrom(step: number): Promise<void> {
  const original = await call('save', { name: `before branching at step ${step}` });
  const { putRun } = await import('../storage/db');
  await putRun(original);
  await persistFiles();
  ownsDisk = false;
  returnToLive();
  await call('branch', { step });
  notify(
    'Branched from the past',
    `The machine now continues from step ${step}. The original run was saved in the Kernel Inspector.`,
    'good',
  );
}

export const isScratchDisk = (): boolean => !ownsDisk;

export function startDesktop(): () => void {
  return watchKernel();
}
