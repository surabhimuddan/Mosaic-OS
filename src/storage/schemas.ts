import { z } from 'zod';
import { MAX_NAME, MAX_PATH, MAX_TEXT, type Command } from '../kernel/core/Commands';
import { systemConfigSchema } from '../kernel/core/SystemConfig';
import type { Instr } from '../kernel/core/types';
import { MAX_JOURNAL, MAX_RUN_STEPS, type SavedRun } from '../kernel/debugging/Session';
import { MAX_NODES } from '../kernel/filesystem/VirtualFileSystem';

/**
 * Imported files are data from outside. Everything is parsed against these schemas before use, unknown
 * keys are dropped, sizes are bounded, and nothing in them is ever executed as code.
 */
const n = (min: number, max: number) => z.number().int().min(min).max(max);
const name = z.string().max(MAX_NAME);
const text = z.string().max(MAX_TEXT);
const ms = n(0, 1_000_000);

export const instrSchema: z.ZodType<Instr> = z.lazy(() =>
  z.discriminatedUnion('op', [
    z.object({ op: z.literal('COMPUTE'), ms }),
    z.object({ op: z.literal('MEM'), addr: n(0, 1e9), write: z.boolean().optional() }),
    z.object({ op: z.literal('IO'), ms, device: z.enum(['io', 'printer']).optional() }),
    z.object({ op: z.literal('DISK'), cylinder: n(0, 1000), write: z.boolean().optional() }),
    z.object({ op: z.literal('SLEEP'), ms }),
    z.object({ op: z.literal('READ_SHARED'), name, reg: name }),
    z.object({ op: z.literal('WRITE_SHARED'), name, reg: name }),
    z.object({ op: z.literal('ADD'), reg: name, value: z.number().int() }),
    z.object({ op: z.literal('ACQUIRE'), name }),
    z.object({ op: z.literal('RELEASE'), name }),
    z.object({ op: z.literal('WAIT'), name }),
    z.object({ op: z.literal('SIGNAL'), name }),
    z.object({ op: z.literal('ALLOCATE'), pages: n(0, 4096) }),
    z.object({ op: z.literal('FREE'), pages: n(0, 4096) }),
    z.object({
      op: z.literal('FORK'),
      name: name.optional(),
      child: z.array(instrSchema).max(2000).optional(),
    }),
    z.object({ op: z.literal('EXEC'), name, program: z.array(instrSchema).max(2000) }),
    z.object({ op: z.literal('WAIT_CHILD') }),
    z.object({ op: z.literal('SEND'), channel: name, data: text, nonblocking: z.boolean().optional() }),
    z.object({ op: z.literal('RECV'), channel: name, nonblocking: z.boolean().optional() }),
    z.object({ op: z.literal('OPEN'), path: name, create: z.boolean().optional() }),
    z.object({ op: z.literal('READ') }),
    z.object({ op: z.literal('WRITE'), content: text }),
    z.object({ op: z.literal('CLOSE') }),
    z.object({ op: z.literal('YIELD') }),
    z.object({ op: z.literal('WAIT_INPUT') }),
    z.object({ op: z.literal('EXIT'), code: z.number().int().optional() }),
  ]),
);

const program = z.array(instrSchema).max(5000);

const path = z.string().max(MAX_PATH);
export const fsImageSchema = z.object({
  dirs: z.array(path).max(MAX_NODES),
  files: z.array(z.object({ path, content: text })).max(MAX_NODES),
  readonly: z
    .array(path)
    .max(2 * MAX_NODES)
    .optional(),
});

const fsOpSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('mkdir'), path: name }),
  z.object({ kind: z.literal('touch'), path: name }),
  z.object({ kind: z.literal('write'), path: name, content: text }),
  z.object({ kind: z.literal('remove'), path: name, recursive: z.boolean().optional() }),
  z.object({ kind: z.literal('rename'), from: name, to: name }),
  z.object({ kind: z.literal('read'), path: name }),
  z.object({ kind: z.literal('chmod'), path: name, writable: z.boolean() }),
]);

const pid = n(0, 1e9);

/** Defaults would silently overwrite settings in a patch, so strip them. */
const patchSchema = z.record(z.string(), z.unknown()).transform((v, ctx) => {
  const r = systemConfigSchema.partial().safeParse(v);
  if (!r.success) {
    ctx.addIssue({ code: 'custom', message: 'invalid configuration patch' });
    return z.NEVER;
  }
  return Object.fromEntries(Object.entries(r.data).filter(([k]) => k in v));
});

export const commandSchema: z.ZodType<Command> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('spawn'),
    spec: z.object({
      name,
      arrival: ms.optional(),
      program,
      threads: z.array(program).max(16).optional(),
      priority: n(0, 99).optional(),
      queueClass: n(0, 4).optional(),
      pages: n(0, 4096).optional(),
      parent: pid.optional(),
      kind: z.enum(['user', 'app', 'system']).optional(),
    }),
  }),
  z.object({ type: z.literal('kill'), pid, reason: name.optional() }),
  z.object({ type: z.literal('suspend'), pid }),
  z.object({ type: z.literal('resume'), pid }),
  z.object({ type: z.literal('nice'), pid, priority: z.number() }),
  z.object({ type: z.literal('configure'), patch: patchSchema }),
  z.object({ type: z.literal('resizeFrames'), frames: z.number().int().max(256) }),
  z.object({ type: z.literal('input'), pid, work: z.array(instrSchema).max(500), label: name.optional() }),
  z.object({ type: z.literal('semaphore'), name, value: z.number().int() }),
  z.object({ type: z.literal('shared'), name, value: z.number().int() }),
  z.object({ type: z.literal('channel'), name, capacity: z.number().int() }),
  z.object({ type: z.literal('recoverDeadlock') }),
  z.object({ type: z.literal('fs'), pid, op: fsOpSchema }),
  z.object({ type: z.literal('loadFs'), image: fsImageSchema }),
  z.object({ type: z.literal('reap') }),
]);

export const savedRunSchema: z.ZodType<SavedRun> = z.object({
  format: z.literal('mosaic-run'),
  version: z.literal(1),
  name,
  config: systemConfigSchema,
  journal: z.array(z.object({ step: n(0, 1e9), time: n(0, 1e12), command: commandSchema })).max(MAX_JOURNAL),
  step: n(0, MAX_RUN_STEPS),
  time: n(0, 1e12),
  fingerprint: z.string().max(16),
});

export const prefsSchema = z.object({
  theme: z.enum(['blue-hour', 'meadow', 'after-midnight', 'paper-terminal']).default('blue-hour'),
  motion: z.enum(['system', 'full', 'reduced']).default('system'),
  hints: z.boolean().default(true),
  speed: z.number().min(0).max(100).default(1),
  /** Boot animation already seen once. */
  booted: z.boolean().default(false),
  welcomed: z.boolean().default(false),
  config: systemConfigSchema.nullable().default(null),
});
export type Prefs = z.infer<typeof prefsSchema>;

export const EXPERIMENT_KINDS = ['cpu', 'pages', 'disk', 'allocation', 'banker', 'graph', 'files'] as const;
export const experimentSchema = z.object({
  id: z.string().max(80),
  kind: z.enum(EXPERIMENT_KINDS),
  name,
  createdAt: z.number(),
  /** Input of the lab that saved it. Each lab validates its own shape when loading. */
  data: z.record(z.string(), z.unknown()),
});
export type Experiment = z.infer<typeof experimentSchema>;

export const progressSchema = z.object({
  id: z.string().max(80),
  done: z.boolean(),
  attempts: n(0, 1e6),
  correct: n(0, 1e6),
  at: z.number(),
});
export type Progress = z.infer<typeof progressSchema>;

export const backupSchema = z.object({
  format: z.literal('mosaic-backup'),
  version: z.literal(1),
  exportedAt: z.string().max(40),
  prefs: prefsSchema,
  files: fsImageSchema,
  experiments: z.array(experimentSchema).max(2000),
  progress: z.array(progressSchema).max(2000),
  runs: z.array(savedRunSchema).max(100),
});
export type Backup = z.infer<typeof backupSchema>;

/** Parse JSON against a schema, with an error message a person can act on. */
export function parseJson<T>(schema: z.ZodType<T>, json: string): T {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  const i = r.error.issues[0];
  throw new Error(
    `This file does not match the expected format (${i.path.join('.') || 'top level'}: ${i.message}).`,
  );
}
