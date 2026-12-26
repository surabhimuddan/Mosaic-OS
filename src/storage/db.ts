import Dexie, { type Table } from 'dexie';
import type { SavedRun } from '../kernel/debugging/Session';
import type { FsImage } from '../kernel/filesystem/VirtualFileSystem';
import {
  backupSchema,
  fsImageSchema,
  prefsSchema,
  savedRunSchema,
  type Backup,
  type Experiment,
  type Prefs,
  type Progress,
} from './schemas';

// To change the layout add this.version(2) with an upgrade function and leave
// version 1 alone.
class MosaicDb extends Dexie {
  kv!: Table<{ key: string; value: unknown }, string>;
  experiments!: Table<Experiment, string>;
  progress!: Table<Progress, string>;
  runs!: Table<SavedRun & { id: string; savedAt: number }, string>;
  constructor() {
    super('mosaic-os');
    this.version(1).stores({
      kv: 'key',
      experiments: 'id, kind, createdAt',
      progress: 'id',
      runs: 'id, savedAt',
    });
  }
}

export const db = new MosaicDb();

// private windows may block IndexedDB, the app should still work then
async function safely<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch (e) {
    console.warn('Storage is unavailable:', (e as Error).message);
    return fallback;
  }
}

// after a restore the old page keeps running until the reload, so block its
// writes
let frozen = false;
const write = (work: () => Promise<unknown>): Promise<boolean> =>
  safely(async () => {
    if (frozen) return false;
    await work();
    return true;
  }, false);

async function replaceAll(work: () => Promise<unknown>): Promise<void> {
  frozen = true;
  try {
    await db.transaction(
      'rw',
      db.kv,
      db.experiments,
      db.progress,
      db.runs,
      work,
    );
  } catch (e) {
    frozen = false;
    throw e;
  }
}

// only for tests, normally a reload does this
export const thaw = () => void (frozen = false);

export const loadPrefs = (): Promise<Prefs> =>
  safely(async () => {
    const r = prefsSchema.safeParse((await db.kv.get('prefs'))?.value ?? {});
    return r.success ? r.data : prefsSchema.parse({});
  }, prefsSchema.parse({}));
export const savePrefs = (p: Prefs) =>
  write(() => db.kv.put({ key: 'prefs', value: p }));

// damaged = something is stored but can't be used
export const loadFiles = (): Promise<{
  image: FsImage | null;
  damaged: boolean;
}> =>
  safely(
    async () => {
      const value = (await db.kv.get('files'))?.value;
      const r = fsImageSchema.safeParse(value);
      if (r.success) return { image: r.data, damaged: false };
      if (value !== undefined) await setAside(value);
      return { image: null, damaged: value !== undefined };
    },
    { image: null, damaged: false },
  );
export const saveFiles = (image: FsImage) =>
  write(() => db.kv.put({ key: 'files', value: image }));
// keep one copy of broken files
export const setAside = (files: unknown) =>
  write(() => db.kv.put({ key: 'files-set-aside', value: files }));

export const listExperiments = (kind: Experiment['kind']) =>
  safely(
    () =>
      db.experiments.where('kind').equals(kind).reverse().sortBy('createdAt'),
    [],
  );
export const putExperiment = (e: Experiment) =>
  write(() => db.experiments.put(e));
export const deleteExperiment = (id: string) =>
  write(() => db.experiments.delete(id));

export const listProgress = () => safely(() => db.progress.toArray(), []);
export const putProgress = (p: Progress) => write(() => db.progress.put(p));

export const listRuns = () =>
  safely(() => db.runs.orderBy('savedAt').reverse().toArray(), []);
export function putRun(run: SavedRun): Promise<boolean> {
  const checked = savedRunSchema.parse(run);
  return write(() =>
    db.runs.put({ ...checked, id: crypto.randomUUID(), savedAt: Date.now() }),
  );
}
export const deleteRun = (id: string) => write(() => db.runs.delete(id));

export async function exportBackup(files: FsImage): Promise<Backup> {
  return {
    format: 'mosaic-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    prefs: await loadPrefs(),
    files,
    experiments: await db.experiments.toArray(),
    progress: await db.progress.toArray(),
    // one broken run shouldn't block the whole backup
    runs: (await db.runs.toArray())
      .flatMap((r) => savedRunSchema.safeParse(r).data ?? [])
      .slice(-100),
  };
}

// one transaction, reload the page afterwards
export async function restoreBackup(input: Backup): Promise<void> {
  const b = backupSchema.parse(input);
  await replaceAll(async () => {
    await Promise.all([
      db.kv.clear(),
      db.experiments.clear(),
      db.progress.clear(),
      db.runs.clear(),
    ]);
    await db.kv.bulkPut([
      { key: 'prefs', value: b.prefs },
      { key: 'files', value: b.files },
    ]);
    await db.experiments.bulkPut(b.experiments);
    await db.progress.bulkPut(b.progress);
    await db.runs.bulkPut(
      b.runs.map((r, i) => ({
        ...r,
        id: crypto.randomUUID(),
        savedAt: Date.now() + i,
      })),
    );
  });
}

// reload the page afterwards
export async function clearAll(): Promise<void> {
  await replaceAll(() =>
    Promise.all([
      db.kv.clear(),
      db.experiments.clear(),
      db.progress.clear(),
      db.runs.clear(),
    ]),
  );
}
