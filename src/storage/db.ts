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

/**
 * Everything the user makes is kept in IndexedDB, in this browser only. Clearing site data deletes it;
 * the Settings app can export a backup. To change the layout, add `this.version(2)` with an upgrade
 * function and leave version 1 in place.
 */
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

/** Private windows may refuse IndexedDB. The app must still work, only without memory. */
async function safely<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch (e) {
    console.warn('Storage is unavailable:', (e as Error).message);
    return fallback;
  }
}

export const loadPrefs = (): Promise<Prefs> =>
  safely(async () => {
    const r = prefsSchema.safeParse((await db.kv.get('prefs'))?.value ?? {});
    return r.success ? r.data : prefsSchema.parse({});
  }, prefsSchema.parse({}));
export const savePrefs = (p: Prefs) =>
  safely(() => db.kv.put({ key: 'prefs', value: p }).then(() => true), false);

export const loadFiles = (): Promise<FsImage | null> =>
  safely(async () => {
    const r = fsImageSchema.safeParse((await db.kv.get('files'))?.value);
    return r.success ? r.data : null;
  }, null);
export const saveFiles = (image: FsImage) =>
  safely(() => db.kv.put({ key: 'files', value: image }).then(() => true), false);

export const listExperiments = (kind: Experiment['kind']) =>
  safely(() => db.experiments.where('kind').equals(kind).reverse().sortBy('createdAt'), []);
export const putExperiment = (e: Experiment) => safely(() => db.experiments.put(e).then(() => true), false);
export const deleteExperiment = (id: string) =>
  safely(() => db.experiments.delete(id).then(() => true), false);

export const listProgress = () => safely(() => db.progress.toArray(), []);
export const putProgress = (p: Progress) => safely(() => db.progress.put(p).then(() => true), false);

export const listRuns = () => safely(() => db.runs.orderBy('savedAt').reverse().toArray(), []);
export const putRun = (run: SavedRun) =>
  safely(() => db.runs.put({ ...run, id: crypto.randomUUID(), savedAt: Date.now() }).then(() => true), false);
export const deleteRun = (id: string) => safely(() => db.runs.delete(id).then(() => true), false);

export async function exportBackup(files: FsImage): Promise<Backup> {
  return {
    format: 'mosaic-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    prefs: await loadPrefs(),
    files,
    experiments: await db.experiments.toArray(),
    progress: await db.progress.toArray(),
    runs: (await db.runs.toArray()).map((r) => savedRunSchema.parse(r)),
  };
}

/** Replace all stored data. One transaction: a failure leaves the old data intact. */
export async function restoreBackup(input: Backup): Promise<void> {
  const b = backupSchema.parse(input);
  await db.transaction('rw', db.kv, db.experiments, db.progress, db.runs, async () => {
    await Promise.all([db.kv.clear(), db.experiments.clear(), db.progress.clear(), db.runs.clear()]);
    await db.kv.bulkPut([
      { key: 'prefs', value: b.prefs },
      { key: 'files', value: b.files },
    ]);
    await db.experiments.bulkPut(b.experiments);
    await db.progress.bulkPut(b.progress);
    await db.runs.bulkPut(b.runs.map((r, i) => ({ ...r, id: crypto.randomUUID(), savedAt: Date.now() + i })));
  });
}

export async function clearAll(): Promise<void> {
  await db.transaction('rw', db.kv, db.experiments, db.progress, db.runs, () =>
    Promise.all([db.kv.clear(), db.experiments.clear(), db.progress.clear(), db.runs.clear()]),
  );
}
