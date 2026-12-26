import { useState } from 'react';
import { openApp, reboot } from '../../desktop/controller';
import { DEFAULT_FILES } from '../../desktop/defaultFiles';
import type { AppProps } from '../../desktop/registry';
import {
  DESKTOP_CONFIG,
  DISK_ALGORITHMS,
  FILE_ALLOCATIONS,
  HOT_CONFIG,
  ONLINE_REPLACEMENT,
  SCHEDULERS,
  makeConfig,
  type SystemConfig,
} from '../../kernel/core/SystemConfig';
import { DISK_NAMES } from '../../kernel/io/DiskScheduler';
import { POLICIES } from '../../kernel/scheduling';
import { clearAll, exportBackup, restoreBackup } from '../../storage/db';
import { backupSchema, parseJson, type Prefs } from '../../storage/schemas';
import { call, command, useKernel } from '../../stores/kernel';
import { bootConfig, setPrefs, usePrefs } from '../../stores/prefs';
import { confirm, notify, useUi } from '../../stores/ui';
import { minimizeWindow, useWindows } from '../../stores/windows';
import { REPORT_FORM } from '../report/form';
import {
  Button,
  Check,
  NumberField,
  Panel,
  Segmented,
  Select,
  Tabs,
} from '../../ui/controls';
import { download } from '../../ui/format';

const THEMES: {
  value: Prefs['theme'];
  label: string;
  note: string;
  colors: string[];
}[] = [
  {
    value: 'blue-hour',
    label: 'Blue Hour',
    note: 'An observatory adrift at dusk',
    colors: ['#122350', '#6b80b0', '#f2c793', '#4c9a72', '#4e4a6e'],
  },
  {
    value: 'meadow',
    label: 'Meadow',
    note: 'The same station, by day',
    colors: ['#5da9e8', '#d5ecf8', '#fffaf0', '#a6da74', '#4f9850'],
  },
  {
    value: 'after-midnight',
    label: 'After Midnight',
    note: 'Aurora and darker windows',
    colors: ['#05070f', '#162647', '#4fd9a8', '#ffd27a', '#262c4a'],
  },
  {
    value: 'paper-terminal',
    label: 'Paper Terminal',
    note: 'Quiet, warm, printable',
    colors: ['#f4f0e6', '#dbd6cb', '#c9705a', '#8fa18a', '#53525a'],
  },
];

type Tab = 'look' | 'machine' | 'data' | 'about';

export default function SettingsApp({ params }: AppProps) {
  const [tab, setTab] = useState<Tab>((params.tab as Tab) ?? 'look');
  return (
    <div className="app">
      <Tabs
        label="Settings"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'look', label: 'Appearance' },
          { value: 'machine', label: 'Simulated machine' },
          { value: 'data', label: 'Your data' },
          { value: 'about', label: 'Shortcuts and about' },
        ]}
      />
      {tab === 'look' ? (
        <Look />
      ) : tab === 'machine' ? (
        <Machine />
      ) : tab === 'data' ? (
        <Data />
      ) : (
        <About />
      )}
    </div>
  );
}

function Look() {
  const { theme, motion, hints } = usePrefs();
  return (
    <div className="page">
      <Panel title="Theme and wallpaper">
        <div className="themes" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={theme === t.value}
              className="theme"
              onClick={() => setPrefs({ theme: t.value })}
            >
              <span className="theme-strip">
                {t.colors.map((c) => (
                  <i key={c} style={{ background: c }} />
                ))}
              </span>
              <strong>{t.label}</strong>
              <small className="muted">{t.note}</small>
            </button>
          ))}
        </div>
      </Panel>
      <Panel title="Motion and hints">
        <div className="row">
          <Segmented
            label="Animation"
            value={motion}
            onChange={(m) => setPrefs({ motion: m })}
            options={[
              { value: 'system', label: 'Follow the system' },
              { value: 'full', label: 'Animated' },
              { value: 'reduced', label: 'Reduced' },
            ]}
          />
        </div>
        <Check
          label="Show educational hints in the labs"
          checked={hints}
          onChange={(v) => setPrefs({ hints: v })}
        />
      </Panel>
    </div>
  );
}

const opts = <T extends string>(ids: readonly T[], name: (id: T) => string) =>
  ids.map((value) => ({ value, label: name(value) }));

const FORM_KEYS = [
  'scheduler',
  'quantum',
  'contextSwitchCost',
  'syscallCost',
  'cores',
  'priorityOrder',
  'frames',
  'kernelFrames',
  'pageSize',
  'replacement',
  'tlbEntries',
  'tlbAsid',
  'diskAlgorithm',
  'seekCylindersPerMs',
  'diskServiceMs',
  'fileAllocation',
  'seed',
] as const satisfies readonly (keyof SystemConfig)[];
const pickForm = (c: SystemConfig): Partial<SystemConfig> =>
  Object.fromEntries(FORM_KEYS.map((k) => [k, c[k]]));

function Machine() {
  // the terminal and the labs can change this too
  const current = useKernel((s) => s.live?.config) ?? bootConfig();
  const [edits, setEdits] = useState<Partial<SystemConfig>>({});
  const draft: SystemConfig = { ...current, ...edits };
  const changed = FORM_KEYS.filter((k) => draft[k] !== current[k]);
  const cold = changed.filter(
    (k) => !(HOT_CONFIG as readonly string[]).includes(k),
  );
  const set = <K extends keyof SystemConfig>(k: K, v: SystemConfig[K]) =>
    setEdits((d) => ({ ...d, [k]: v }));
  const number = (
    k: {
      [K in keyof SystemConfig]: SystemConfig[K] extends number ? K : never;
    }[keyof SystemConfig],
    label: string,
    min: number,
    max: number,
  ) => (
    <NumberField
      label={label}
      value={draft[k]}
      min={min}
      max={max}
      onChange={(v) => set(k, v as never)}
    />
  );

  let error: string | null = null;
  try {
    makeConfig(draft);
  } catch (e) {
    error = (e as Error).message;
  }

  const apply = async () => {
    // only apply what this form shows
    const config = makeConfig({ ...bootConfig(), ...pickForm(draft) });
    if (cold.length)
      return confirm({
        title: 'Reboot the simulated machine?',
        body: `${cold.join(', ')} can only change at boot. Running processes end; your files and open windows stay.`,
        confirm: 'Reboot',
        onConfirm: () => {
          setPrefs({ config });
          setEdits({});
          reboot();
        },
      });
    const r = await command({
      type: 'configure',
      patch: Object.fromEntries(changed.map((k) => [k, draft[k]])),
    });
    if (!r.ok) return notify('Not applied', r.error, 'bad');
    setPrefs({ config });
    setEdits({});
    notify('Applied to the running machine', undefined, 'good');
  };

  return (
    <div className="page">
      <div className="cols">
        <Panel title="Processor">
          <Select
            label="Scheduler"
            value={draft.scheduler}
            onChange={(v) => set('scheduler', v)}
            options={opts(SCHEDULERS, (s) => POLICIES[s].name)}
          />
          <div className="row end">
            {number('quantum', 'Quantum (ms)', 1, 1000)}
            {number('contextSwitchCost', 'Switch cost (ms)', 0, 100)}
            {number('syscallCost', 'System call (ms)', 0, 20)}
            {number('cores', 'Cores', 1, 4)}
          </div>
          <Select
            label="Priority order"
            value={draft.priorityOrder}
            onChange={(v) => set('priorityOrder', v)}
            options={[
              { value: 'lower', label: 'Lower number wins' },
              { value: 'higher', label: 'Higher number wins' },
            ]}
          />
        </Panel>
        <Panel title="Memory">
          <div className="row end">
            {number('frames', 'Frames', 2, 256)}
            {number('kernelFrames', 'Kernel frames', 0, 64)}
            <Select
              label="Page size (bytes)"
              value={String(draft.pageSize)}
              onChange={(v) => set('pageSize', Number(v))}
              options={opts(['256', '512', '1024', '2048', '4096'], String)}
            />
          </div>
          <p className="small muted mono">
            {draft.frames} × {draft.pageSize} ={' '}
            {((draft.frames * draft.pageSize) / 1024).toFixed(0)} KB of virtual
            RAM
          </p>
          <Select
            label="Page replacement"
            value={draft.replacement}
            onChange={(v) => set('replacement', v)}
            options={opts(ONLINE_REPLACEMENT, (s) => s.toUpperCase())}
          />
          <div className="row end">
            {number('tlbEntries', 'TLB entries', 0, 64)}
            <Check
              label="Address-space tags (no TLB flush)"
              checked={draft.tlbAsid}
              onChange={(v) => set('tlbAsid', v)}
            />
          </div>
        </Panel>
        <Panel title="Disk and files">
          <Select
            label="Disk scheduling"
            value={draft.diskAlgorithm}
            onChange={(v) => set('diskAlgorithm', v)}
            options={opts(DISK_ALGORITHMS, (s) => DISK_NAMES[s])}
          />
          <div className="row end">
            {number('seekCylindersPerMs', 'Cylinders per ms', 1, 1000)}
            {number('diskServiceMs', 'Service (ms)', 1, 1000)}
          </div>
          <Select
            label="File allocation (new and rewritten files)"
            value={draft.fileAllocation}
            onChange={(v) => set('fileAllocation', v)}
            options={opts(
              FILE_ALLOCATIONS,
              (s) => s[0].toUpperCase() + s.slice(1),
            )}
          />
        </Panel>
        <Panel title="Determinism">
          <div className="row end">{number('seed', 'Seed', 0, 0xffffffff)}</div>
          <p className="small muted">
            The same seed and the same actions at the same virtual times always
            produce the same run.
          </p>
        </Panel>
      </div>
      {error && <p className="note bad">{error}</p>}
      <div className="toolbar">
        <Button
          kind="primary"
          disabled={!changed.length || error !== null}
          onClick={() => void apply()}
        >
          {cold.length ? 'Apply and reboot' : 'Apply'}
        </Button>
        <Button disabled={!changed.length} onClick={() => setEdits({})}>
          Discard changes
        </Button>
        <Button onClick={() => setEdits(pickForm(DESKTOP_CONFIG))}>
          Load defaults
        </Button>
        <Button
          onClick={() =>
            confirm({
              title: 'Reboot now?',
              body: 'Every simulated process restarts. Files on the virtual disk are kept.',
              confirm: 'Reboot',
              onConfirm: reboot,
            })
          }
        >
          Reboot
        </Button>
      </div>
    </div>
  );
}

function Data() {
  const save = async () => {
    try {
      const b = await exportBackup(await call('image', {}));
      download(
        `mosaic-backup-${b.exportedAt.slice(0, 10)}.json`,
        JSON.stringify(b, null, 1),
        'application/json',
      );
    } catch (e) {
      notify('Backup failed', (e as Error).message, 'bad');
    }
  };
  const restore = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 20_000_000)
        throw new Error('This file is larger than 20 MB.');
      const b = parseJson(backupSchema, await file.text());
      confirm({
        title: 'Replace everything with this backup?',
        body: `It holds ${b.files.files.length} files, ${b.experiments.length} saved experiments and ${b.runs.length} recorded runs. What is stored now will be overwritten.`,
        confirm: 'Restore backup',
        danger: true,
        onConfirm: () =>
          void restoreBackup(b).then(
            () => location.reload(),
            (e: Error) => notify('Nothing was changed', e.message, 'bad'),
          ),
      });
    } catch (e) {
      notify('Cannot read this backup', (e as Error).message, 'bad');
    }
  };
  return (
    <div className="page">
      <p className="note info">
        Everything you make is stored in this browser, on this device, and is
        never uploaded. Clearing the site data in your browser deletes it, so
        export a backup if it matters.
      </p>
      <Panel title="Backup">
        <p className="muted">
          A backup is one JSON file with your virtual files, saved experiments,
          recorded runs, progress and settings.
        </p>
        <div className="row">
          <Button kind="primary" onClick={() => void save()}>
            Export backup
          </Button>
          <label className="btn">
            Restore from file
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(e) => {
                void restore(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </Panel>
      <Panel title="Example files">
        <p className="muted">
          Put the original example files back. Files you made are kept; an
          example you edited is overwritten.
        </p>
        <div>
          <Button
            onClick={() =>
              void command({ type: 'loadFs', image: DEFAULT_FILES }).then((r) =>
                notify(
                  !r.ok
                    ? 'Not restored'
                    : r.value
                      ? 'Not every example file was restored'
                      : 'Example files restored',
                  r.ok ? r.value : r.error,
                  !r.ok ? 'bad' : r.value ? 'warn' : 'good',
                ),
              )
            }
          >
            Restore example files
          </Button>
        </div>
      </Panel>
      <Panel title="Start over">
        <p className="muted">
          Deletes all files, experiments, recorded runs, progress and settings
          from this browser.
        </p>
        <div>
          <Button
            kind="danger"
            onClick={() =>
              confirm({
                title: 'Delete all MOSAIC data?',
                body: 'Files, experiments, runs, progress and settings in this browser will be erased. Without a backup they cannot be recovered.',
                confirm: 'Delete everything',
                danger: true,
                onConfirm: () =>
                  void clearAll().then(
                    () => location.reload(),
                    (e: Error) =>
                      notify('Nothing was deleted', e.message, 'bad'),
                  ),
              })
            }
          >
            Delete everything
          </Button>
        </div>
      </Panel>
    </div>
  );
}

const KEYS: [string, string][] = [
  ['Ctrl + Space', 'Open the launcher'],
  ['Alt + X', 'X-Ray Mode'],
  ['Alt + P', 'Run or pause the simulation'],
  ['Alt + S', 'Step one event'],
  ['Alt + I', 'Step one instruction'],
  ['Alt + T', 'New terminal'],
  ['Alt + `', 'Next window'],
  ['Alt + M', 'Minimise window'],
  ['Alt + W', 'Close window'],
  ['Alt + arrows', 'Move the focused window; add Shift to resize it'],
];

function About() {
  return (
    <div className="page">
      <Panel title="Keyboard">
        <dl className="pairs">
          {KEYS.map(([k, v]) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt className="mono">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="Tutorial and creator">
        <Button
          onClick={() => {
            // the card sits under the windows
            for (const w of useWindows.getState().windows) minimizeWindow(w.id);
            useUi.setState({ welcome: true });
          }}
        >
          Show the welcome card
        </Button>
      </Panel>
      {REPORT_FORM && (
        <Panel title="Found a bug, or have an idea?">
          <Button onClick={() => openApp('report')}>Report a bug</Button>
        </Panel>
      )}
      <Panel title="What MOSAIC OS is">
        <p>
          An educational simulator. Processes, memory, disk and system calls
          exist only as data inside this page. It is not a bootable operating
          system or a virtual machine, and it cannot see or change your
          computer.
        </p>
        <p className="muted">
          Fonts: Manrope, IBM Plex Mono and Pixelify Sans (SIL Open Font
          License). Interface icons: Lucide (ISC). App icons, logo and
          wallpapers are drawn by the program itself.
        </p>
      </Panel>
    </div>
  );
}
