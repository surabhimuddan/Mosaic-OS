import type { FsImage } from '../filesystem/VirtualFileSystem';
import type { SystemConfig } from './SystemConfig';
import type { Instr, Pid, Time } from './types';

export interface SpawnSpec {
  name: string;
  /** Absolute virtual arrival time; defaults to now. */
  arrival?: Time;
  program: readonly Instr[];
  /** Programs of additional threads sharing the process's memory and variables. */
  threads?: Instr[][];
  priority?: number;
  queueClass?: number;
  /** Virtual pages in the address space. */
  pages?: number;
  parent?: Pid;
  kind?: 'user' | 'app' | 'system';
}

/**
 * Every external change to the machine goes through Kernel.dispatch as one of these records. The
 * journal of commands, with the step at which each was applied, is all replay needs.
 */
export type Command =
  | { type: 'spawn'; spec: SpawnSpec }
  | { type: 'kill'; pid: Pid; reason?: string }
  | { type: 'suspend'; pid: Pid }
  | { type: 'resume'; pid: Pid }
  | { type: 'nice'; pid: Pid; priority: number }
  | { type: 'configure'; patch: Partial<SystemConfig> }
  | { type: 'resizeFrames'; frames: number }
  /** User input for an app: extra work, delivered by a keyboard interrupt. */
  | { type: 'input'; pid: Pid; work: Instr[]; label?: string }
  | { type: 'semaphore'; name: string; value: number }
  | { type: 'shared'; name: string; value: number }
  | { type: 'channel'; name: string; capacity: number }
  | { type: 'recoverDeadlock' }
  | { type: 'fs'; pid: Pid; op: FsOp }
  | { type: 'loadFs'; image: FsImage }
  /** Forget finished processes. */
  | { type: 'reap' };

export type FsOp =
  | { kind: 'mkdir'; path: string }
  | { kind: 'touch'; path: string }
  | { kind: 'write'; path: string; content: string }
  | { kind: 'remove'; path: string; recursive?: boolean }
  | { kind: 'rename'; from: string; to: string }
  | { kind: 'read'; path: string }
  | { kind: 'chmod'; path: string; writable: boolean };

/** Bounds on what a command may carry. Saved runs and backups are checked against the same numbers. */
export const MAX_NAME = 600;
export const MAX_PATH = 500;
export const MAX_TEXT = 100_000;

/**
 * Why a command is too large to be recorded, or null. Every recorded command must fit in a saved run,
 * or one oversized paste would make the whole run impossible to export.
 */
export function oversize(command: Command): string | null {
  const walk = (v: unknown, key: string): string | null => {
    if (typeof v === 'string') {
      const long = key === 'content' || key === 'data';
      if (v.length <= (long ? MAX_TEXT : MAX_NAME)) return null;
      return long
        ? `the text has ${v.length} characters; at most ${MAX_TEXT} fit in one operation`
        : `${key} is too long (${v.length} characters, at most ${MAX_NAME})`;
    }
    if (typeof v !== 'object' || v === null) return null;
    for (const [k, x] of Object.entries(v)) {
      const problem = walk(x, Array.isArray(v) ? key : k);
      if (problem) return problem;
    }
    return null;
  };
  return walk(command, 'command');
}

export type CommandResult = { ok: true; pid?: Pid; value?: string } | { ok: false; error: string };
