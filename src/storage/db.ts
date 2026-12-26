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

/**
 * After a restore or a wipe the page reloads, but until then its timers still run and hold old data.
 * While frozen, nothing they save reaches the disk.
 */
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
    await db.transaction('rw', db.kv, db.experiments, db.progress, db.runs, work);
  } catch (e) {
    frozen = false;
    throw e;
  }
}

/** Only a fresh page may write again. Tests use this in place of a reload. */
export const thaw = () => void (frozen = false);

export const loadPrefs = (): Promise<Prefs> =>
  safely(async () => {
    const r = prefsSchema.safeParse((await db.kv.get('prefs'))?.value ?? {});
    return r.success ? r.data : prefsSchema.parse({});
  }, prefsSchema.parse({}));
export const savePrefs = (p: Prefs) => write(() => db.kv.put({ key: 'prefs', value: p }));

/** `damaged` means something was stored but cannot be used; it is set aside before anything replaces it. */
export const loadFiles = (): Promise<{ image: FsImage | null; damaged: boolean }> =>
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
export const saveFiles = (image: FsImage) => write(() => db.kv.put({ key: 'files', value: image }));
/** Keep one copy of files that could not be used, so that they are not lost for good. */
export const setAside = (files: unknown) => write(() => db.kv.put({ key: 'files-set-aside', value: files }));

export const listExperiments = (kind: Experiment['kind']) =>
  safely(() => db.experiments.where('kind').equals(kind).reverse().sortBy('createdAt'), []);
export const putExperiment = (e: Experiment) => write(() => db.experiments.put(e));
export const deleteExperiment = (id: string) => write(() => db.experiments.delete(id));

export const listProgress = () => safely(() => db.progress.toArray(), []);
export const putProgress = (p: Progress) => write(() => db.progress.put(p));

export const listRuns = () => safely(() => db.runs.orderBy('savedAt').reverse().toArray(), []);
/** Checked before it is stored, so that whatever is in the list can be replayed, exported and backed up. */
export function putRun(run: SavedRun): Promise<boolean> {
  const checked = savedRunSchema.parse(run);
  return write(() => db.runs.put({ ...checked, id: crypto.randomUUID(), savedAt: Date.now() }));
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
    // One run that no longer fits the format must not make the backup of everything else impossible.
    runs: (await db.runs.toArray()).flatMap((r) => savedRunSchema.safeParse(r).data ?? []).slice(-100),
  };
}

/** Replace all stored data. One transaction: a failure leaves the old data intact. Reload afterwards. */
export async function restoreBackup(input: Backup): Promise<void> {
  const b = backupSchema.parse(input);
  await replaceAll(async () => {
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

/** Delete all stored data. Reload afterwards. */
export async function clearAll(): Promise<void> {
  await replaceAll(() =>
    Promise.all([db.kv.clear(), db.experiments.clear(), db.progress.clear(), db.runs.clear()]),
  );
}
