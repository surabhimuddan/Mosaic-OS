import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { Session, fingerprint } from '../../src/kernel/debugging/Session';
import {
  clearAll,
  db,
  deleteExperiment,
  exportBackup,
  listExperiments,
  listProgress,
  listRuns,
  loadFiles,
  loadPrefs,
  putExperiment,
  putProgress,
  putRun,
  restoreBackup,
  saveFiles,
  savePrefs,
  thaw,
} from '../../src/storage/db';
import {
  backupSchema,
  commandSchema,
  fsImageSchema,
  parseJson,
  prefsSchema,
  savedRunSchema,
} from '../../src/storage/schemas';

const files = {
  dirs: ['/docs'],
  files: [{ path: '/docs/a.txt', content: 'α' }],
};
const run = () => {
  const s = new Session({ seed: 5 });
  s.dispatch({
    type: 'spawn',
    spec: { name: 'x', program: [{ op: 'COMPUTE', ms: 7 }] },
  });
  s.run();
  return s.save('a run');
};

beforeEach(async () => {
  await clearAll();
  thaw();
});

describe('browser storage', () => {
  it('starts from defaults and remembers what is saved', async () => {
    expect(await loadPrefs()).toEqual(prefsSchema.parse({}));
    expect((await loadFiles()).image).toBeNull();
    await savePrefs({ ...prefsSchema.parse({}), theme: 'meadow' });
    await saveFiles(files);
    expect((await loadPrefs()).theme).toBe('meadow');
    expect((await loadFiles()).image).toEqual(files);
  });

  it('ignores damaged records instead of failing to boot', async () => {
    await db.kv.put({ key: 'prefs', value: { theme: 'chartreuse' } });
    await db.kv.put({ key: 'files', value: 42 });
    expect(await loadPrefs()).toEqual(prefsSchema.parse({}));
    expect(await loadFiles()).toEqual({ image: null, damaged: true });
    expect((await db.kv.get('files-set-aside'))?.value, 'a copy is kept').toBe(
      42,
    );
  });

  it('stores no run that could not be read again, and one such run does not block the backup', async () => {
    const bad = { ...run(), step: -1 };
    expect(() => putRun(bad)).toThrow();
    await db.runs.put({ ...bad, id: 'old', savedAt: 1 });
    await putRun(run());
    expect((await exportBackup(files)).runs).toHaveLength(1);
  });

  it('lists experiments of one kind, newest first', async () => {
    const e = (id: string, kind: 'cpu' | 'disk', createdAt: number) => ({
      id,
      kind,
      name: id,
      createdAt,
      data: { a: 1 },
    });
    await putExperiment(e('old', 'cpu', 1));
    await putExperiment(e('new', 'cpu', 2));
    await putExperiment(e('disk', 'disk', 3));
    expect((await listExperiments('cpu')).map((x) => x.id)).toEqual([
      'new',
      'old',
    ]);
    await deleteExperiment('new');
    expect((await listExperiments('cpu')).map((x) => x.id)).toEqual(['old']);
  });

  it('a backup restores everything it contains, and a stored run still replays', async () => {
    await savePrefs({ ...prefsSchema.parse({}), theme: 'paper-terminal' });
    await saveFiles(files);
    await putProgress({
      id: 'exam:cpu',
      done: false,
      attempts: 3,
      correct: 2,
      at: 1,
    });
    await putExperiment({
      id: 'e',
      kind: 'pages',
      name: 'e',
      createdAt: 1,
      data: { frames: 3 },
    });
    await putRun(run());
    const json = JSON.stringify(await exportBackup(files));
    await clearAll();
    expect(await listRuns()).toEqual([]);
    await restoreBackup(parseJson(backupSchema, json));
    expect((await loadPrefs()).theme).toBe('paper-terminal');
    expect((await loadFiles()).image).toEqual(files);
    expect(await listProgress()).toHaveLength(1);
    expect(await listExperiments('pages')).toHaveLength(1);
    const [stored] = await listRuns();
    expect(fingerprint(Session.restore(stored).kernel.s)).toBe(
      stored.fingerprint,
    );
  });

  it('nothing saved between a restore or a wipe and the reload survives', async () => {
    await saveFiles(files);
    const backup = await exportBackup(files);
    const late = () =>
      saveFiles({
        dirs: [],
        files: [{ path: '/late.txt', content: 'old page' }],
      });
    await restoreBackup(backup);
    expect(await late()).toBe(false);
    expect((await loadFiles()).image).toEqual(files);
    thaw();
    await clearAll();
    await late();
    expect((await loadFiles()).image).toBeNull();
    thaw();
    expect(await late()).toBe(true);
  });

  it('a rejected backup leaves existing data intact', async () => {
    await saveFiles(files);
    await expect(
      restoreBackup({ format: 'mosaic-backup', version: 2 } as never),
    ).rejects.toThrow();
    expect((await loadFiles()).image).toEqual(files);
    expect(await saveFiles(files), 'and saving goes on').toBe(true);
  });
});

describe('validation of imported data', () => {
  it('explains what is wrong', () => {
    expect(() => parseJson(fsImageSchema, '{oops')).toThrow('not valid JSON');
    expect(() =>
      parseJson(fsImageSchema, '{"dirs":[],"files":[{"path":1}]}'),
    ).toThrow(/files\.0\.path/);
  });

  it('accepts only known commands and instructions, and drops unknown keys', () => {
    expect(
      commandSchema.safeParse({ type: 'eval', code: 'alert(1)' }).success,
    ).toBe(false);
    const spawn = (op: object) => ({
      type: 'spawn',
      spec: { name: 'x', program: [op] },
    });
    expect(
      commandSchema.safeParse(spawn({ op: 'SYSTEM', cmd: 'rm' })).success,
    ).toBe(false);
    expect(
      commandSchema.parse(spawn({ op: 'COMPUTE', ms: 1, extra: true })),
    ).toEqual(spawn({ op: 'COMPUTE', ms: 1 }));
    expect(
      commandSchema.safeParse(spawn({ op: 'COMPUTE', ms: -1 })).success,
    ).toBe(false);
  });

  it('a configuration patch keeps exactly the keys it was given', () => {
    expect(
      commandSchema.parse({ type: 'configure', patch: { quantum: 7 } }),
    ).toEqual({
      type: 'configure',
      patch: { quantum: 7 },
    });
  });

  it('bounds the size of a saved run', () => {
    expect(savedRunSchema.safeParse({ ...run(), step: 1e12 }).success).toBe(
      false,
    );
    expect(savedRunSchema.safeParse(run()).success).toBe(true);
  });
});
