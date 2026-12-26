import { useMemo } from 'react';
import { create } from 'zustand';
import type { Command, CommandResult } from '../kernel/core/Commands';
import type { LogEvent } from '../kernel/core/EventTypes';
import type { Instr } from '../kernel/core/types';
import type { KernelView } from '../kernel/debugging/View';
import type { GanttSegment, MetricsSample } from '../kernel/metrics/Timeline';
import { KernelClient } from '../workers/client';
import type {
  FsNode,
  HostApi,
  HostMethod,
  HostUpdate,
  Peek,
} from '../workers/protocol';

const LIMITS = { log: 3000, gantt: 1500, samples: 600 };

interface KernelStore {
  // use useView() if it should follow time travel
  live: KernelView | null;
  past: Peek | null;
  log: LogEvent[];
  gantt: GanttSegment[];
  samples: MetricsSample[];
  fs: FsNode[];
  // cpu share per process over the last SHARE_WINDOW ms, 0..1
  share: Record<number, number>;
  playing: boolean;
  speed: number;
  hostLoad: number;
  panic: string | null;
  epoch: number;
  // the worker crashed (a real bug, not a simulated panic)
  failure: string | null;
}

export const useKernel = create<KernelStore>(() => ({
  live: null,
  past: null,
  log: [],
  gantt: [],
  samples: [],
  fs: [],
  share: {},
  playing: false,
  speed: 1,
  hostLoad: 0,
  panic: null,
  epoch: -1,
  failure: null,
}));

const keep = <T>(old: T[], add: T[], limit: number): T[] => {
  if (!add.length) return old;
  const all = [...old, ...add];
  return all.length > limit ? all.slice(-limit) : all;
};

export const SHARE_WINDOW = 200;
let usage: { now: number; cpu: Map<number, number> }[] = [];

function measureShare(v: KernelView, reset: boolean): Record<number, number> {
  if (reset) usage = [];
  if (usage.at(-1)?.now !== v.now)
    usage.push({
      now: v.now,
      cpu: new Map(v.processes.map((p) => [p.pid, p.cpu])),
    });
  while (usage.length > 2 && v.now - usage[1].now >= SHARE_WINDOW)
    usage.shift();
  const from = usage[0];
  const span = v.now - from.now;
  return Object.fromEntries(
    v.processes.map((p) => [
      p.pid,
      span ? (p.cpu - (from.cpu.get(p.pid) ?? 0)) / span : 0,
    ]),
  );
}

function onUpdate(u: HostUpdate): void {
  const share = measureShare(u.view, u.reset);
  useKernel.setState((s) => ({
    live: u.view,
    past: u.reset ? null : s.past,
    log: keep(u.reset ? [] : s.log, u.log, LIMITS.log),
    gantt: keep(u.reset ? [] : s.gantt, u.gantt, LIMITS.gantt),
    samples: keep(u.reset ? [] : s.samples, u.samples, LIMITS.samples),
    fs: u.fs ?? s.fs,
    share,
    playing: u.playing,
    speed: u.speed,
    hostLoad: u.hostLoad,
    panic: u.panic,
    epoch: u.epoch,
  }));
}

let client: KernelClient | null = null;

export function startKernelClient(): void {
  client ??= new KernelClient(onUpdate, (failure) =>
    useKernel.setState({ failure }),
  );
}

export function stopKernelClient(): void {
  client?.close();
  client = null;
}

export function call<M extends HostMethod>(
  method: M,
  args: HostApi[M]['args'],
): Promise<HostApi[M]['result']> {
  if (!client) return Promise.reject(new Error('the kernel is not running'));
  return client.call(method, args);
}

export const command = (c: Command): Promise<CommandResult> =>
  call('command', { command: c });

export const sendInput = (pid: number, label: string, work: Instr[]) =>
  command({ type: 'input', pid, label, work });

// past state during time travel, otherwise live
export const useView = (): KernelView | null =>
  useKernel((s) => s.past?.view ?? s.live);

export function useHistory() {
  const log = useKernel((s) => s.log);
  const gantt = useKernel((s) => s.gantt);
  const samples = useKernel((s) => s.samples);
  const step = useKernel((s) => s.past?.view.step ?? Infinity);
  return useMemo(() => {
    if (step === Infinity) return { log, gantt, samples };
    const until = <T extends { step: number }>(xs: T[]) =>
      xs.filter((x) => x.step <= step);
    return { log: until(log), gantt: until(gantt), samples: until(samples) };
  }, [log, gantt, samples, step]);
}

let peekToken = 0;

// pauses the live kernel
export async function seek(step: number): Promise<void> {
  const token = ++peekToken;
  if (useKernel.getState().playing)
    await call('play', { playing: false }).catch(() => undefined);
  const past = await call('peek', { step }).catch(() => null);
  // the slider sends many requests, only the last one counts
  if (past && token === peekToken) useKernel.setState({ past });
}

export function returnToLive(): void {
  peekToken++;
  useKernel.setState({ past: null });
}
