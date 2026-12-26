import type { Command, CommandResult } from '../kernel/core/Commands';
import type { LogEvent } from '../kernel/core/EventTypes';
import type { SystemConfig } from '../kernel/core/SystemConfig';
import type { InvariantReport } from '../kernel/debugging/Invariants';
import type { SavedRun } from '../kernel/debugging/Session';
import type { KernelView } from '../kernel/debugging/View';
import type { FsImage } from '../kernel/filesystem/VirtualFileSystem';
import type { GanttSegment, MetricsSample } from '../kernel/metrics/Timeline';
import type { ShellResult } from '../kernel/shell/Shell';

/** Requests the interface can make, with the type of each answer. */
export interface HostApi {
  boot: {
    args: { config: Partial<SystemConfig>; image?: FsImage; setup?: Command[] };
    /** Files of the image that did not fit on the disk, with the reason. */
    result: { lost: string[] };
  };
  command: { args: { command: Command }; result: CommandResult };
  shell: { args: { term: string; pid: number; line: string; date: string }; result: ShellResult };
  commandNames: { args: object; result: string[] };
  play: { args: { playing: boolean }; result: null };
  speed: { args: { speed: number }; result: null };
  stepEvent: { args: object; result: null };
  stepInstruction: { args: object; result: null };
  /** Look at a past step without disturbing the live machine. */
  peek: { args: { step: number }; result: Peek };
  save: { args: { name: string }; result: SavedRun };
  restore: { args: { run: SavedRun }; result: { exact: boolean } };
  branch: { args: { step: number }; result: null };
  readFile: { args: { path: string }; result: string };
  image: { args: object; result: FsImage };
  invariants: { args: object; result: InvariantReport[] };
}
export type HostMethod = keyof HostApi;

export interface Peek {
  view: KernelView;
  /** What changed relative to the step before. */
  diff: string[];
  events: LogEvent[];
}

export type HostRequest = {
  [M in HostMethod]: { id: number; method: M; args: HostApi[M]['args'] };
}[HostMethod];

/** File system entry as the interface sees it: metadata and blocks, but no content. */
export interface FsNode {
  id: number;
  path: string;
  name: string;
  parent: string;
  type: 'file' | 'dir';
  size: number;
  createdAt: number;
  modifiedAt: number;
  writable: boolean;
  blocks: number[];
  indexBlock: number | null;
  strategy: string;
}

export interface HostUpdate {
  kind: 'update';
  /** Changes on boot, restore and branch: everything received before belongs to another machine. */
  epoch: number;
  reset: boolean;
  view: KernelView;
  log: LogEvent[];
  gantt: GanttSegment[];
  samples: MetricsSample[];
  fs?: FsNode[];
  playing: boolean;
  speed: number;
  /** Real time spent simulating, as a share of wall time. Not a property of the simulated CPU. */
  hostLoad: number;
  panic: string | null;
}

export type HostMessage =
  | HostUpdate
  | { kind: 'response'; id: number; ok: true; value: unknown }
  | { kind: 'response'; id: number; ok: false; error: string };
