import { FolderOpen, Redo2, Save, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { guardWindow } from '../../desktop/controller';
import type { AppProps } from '../../desktop/registry';
import type { Instr } from '../../kernel/core/types';
import { call, useKernel } from '../../stores/kernel';
import { setTitle } from '../../stores/windows';
import { Button, IconButton, Select } from '../../ui/controls';
import { baseName } from '../../kernel/filesystem/VirtualFileSystem';
import { plural } from '../../ui/format';

interface Job {
  path: string;
  text: string;
  /** Only log entries after this one can belong to the save. */
  after: number;
}

const MERGE_MS = 500;

export default function EditorApp({ windowId, pid, params, act }: AppProps) {
  const [path, setPath] = useState<string | null>(params.path ?? null);
  const [history, setHistory] = useState<{ items: string[]; at: number }>({ items: [''], at: 0 });
  const [saved, setSaved] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [asking, setAsking] = useState<'save' | 'open' | null>(null);
  const [name, setName] = useState('/home/untitled.txt');
  const lastEdit = useRef(0);
  const files = useKernel((s) => s.fs);
  const playing = useKernel((s) => s.playing);
  const log = useKernel((s) => s.log);
  const text = history.items[history.at];
  const dirty = text !== saved;

  const open = useCallback(
    async (p: string) => {
      try {
        const content = await call('readFile', { path: p });
        act(`open ${p}`, [{ op: 'OPEN', path: p }, { op: 'READ' }, { op: 'CLOSE' }]);
        setPath(p);
        setHistory({ items: [content], at: 0 });
        setSaved(content);
        setMessage(null);
        setAsking(null);
      } catch (e) {
        setMessage({ text: (e as Error).message, bad: true });
      }
    },
    [act],
  );

  // Wait for the process, so that opening the file is charged to it.
  const started = pid !== null;
  useEffect(() => {
    if (params.path && started) void open(params.path);
  }, [params.path, started, open]);

  useEffect(
    () => setTitle(windowId, `${path ? baseName(path) : 'Untitled'}${dirty ? ' *' : ''} – Text Editor`),
    [windowId, path, dirty],
  );

  const pending = job !== null;
  useEffect(
    () =>
      guardWindow(windowId, () =>
        pending
          ? 'The simulated disk has not finished saving this file.'
          : dirty
            ? 'Your changes have not been saved.'
            : null,
      ),
    [windowId, dirty, pending],
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // The save is finished when the kernel says so, not when the button is pressed.
  let stage: string | null = null;
  let result: { ok: boolean; text: string } | null = null;
  if (job) {
    const mine = log.filter((e) => e.seq > job.after && e.pid === pid);
    const failed = mine.find(
      (e) =>
        e.type === 'SYSTEM_CALL' &&
        (e.resource === 'open' || e.resource === 'write') &&
        String(e.data?.ret).startsWith('-1'),
    );
    const written = mine.find((e) => e.type === 'FILE_WRITTEN' && e.resource === job.path);
    const closed = mine.find((e) => e.type === 'FILE_CLOSED' && e.resource === job.path);
    if (failed)
      result = { ok: false, text: `Not saved: ${String(failed.data!.ret).replace(/^-1 \(|\)$/g, '')}` };
    else if (written && closed)
      result = {
        ok: true,
        text: `Saved at ${closed.time} ms: ${plural((written.data!.blocks as number[]).length, 'block')}, ${closed.time - mine[0].time} ms on the simulated machine`,
      };
    else
      stage = !playing
        ? 'The simulation is paused, so the save cannot finish.'
        : written
          ? 'Writing blocks to the disk…'
          : 'Waiting for the simulated CPU…';
  }
  const finished = result && job ? { job, result } : null;
  if (finished) {
    setJob(null);
    setMessage({ text: finished.result.text, bad: !finished.result.ok });
    if (finished.result.ok) setSaved(finished.job.text);
  }

  const edit = (next: string) => {
    const now = Date.now();
    const merge = now - lastEdit.current < MERGE_MS && history.at > 0;
    lastEdit.current = now;
    setHistory((h) => {
      const items = h.items.slice(0, merge ? h.at : h.at + 1).slice(-200);
      return { items: [...items, next], at: items.length };
    });
  };
  const move = (d: -1 | 1) => {
    lastEdit.current = 0;
    setHistory((h) => ({ ...h, at: Math.max(0, Math.min(h.at + d, h.items.length - 1)) }));
  };

  const save = (target: string | null) => {
    if (!target) return setAsking('save');
    if (pending) return;
    setAsking(null);
    setMessage(null);
    setPath(target);
    setJob({ path: target, text, after: useKernel.getState().live?.logSeq ?? 0 });
    const work: Instr[] = [
      { op: 'COMPUTE', ms: 1 },
      { op: 'OPEN', path: target, create: true },
      { op: 'WRITE', content: text },
      { op: 'CLOSE' },
    ];
    act(`save ${target}`, work);
  };

  const list = files.filter((f) => f.type === 'file');
  return (
    <div
      className="app"
      onKeyDown={(e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const k = e.key.toLowerCase();
        const run =
          k === 's'
            ? () => (e.shiftKey ? setAsking('save') : save(path))
            : k === 'o'
              ? () => setAsking('open')
              : k === 'y' || (k === 'z' && e.shiftKey)
                ? () => move(1)
                : k === 'z'
                  ? () => move(-1)
                  : null;
        if (!run) return;
        e.preventDefault();
        run();
      }}
    >
      <div className="toolbar bar">
        <Button
          kind="primary"
          disabled={!started || pending || (!dirty && path !== null)}
          onClick={() => save(path)}
          title="Save (Ctrl+S)"
        >
          <Save size={15} /> Save
        </Button>
        <Button
          disabled={!started || pending}
          onClick={() => {
            setName(path ?? '/home/untitled.txt');
            setAsking('save');
          }}
        >
          Save as
        </Button>
        <Button onClick={() => setAsking('open')} title="Open (Ctrl+O)">
          <FolderOpen size={15} /> Open
        </Button>
        <span className="grow" />
        <IconButton label="Undo" disabled={history.at === 0} onClick={() => move(-1)}>
          <Undo2 size={15} />
        </IconButton>
        <IconButton label="Redo" disabled={history.at === history.items.length - 1} onClick={() => move(1)}>
          <Redo2 size={15} />
        </IconButton>
      </div>
      {asking === 'save' && (
        <form
          className="toolbar bar"
          onSubmit={(e) => {
            e.preventDefault();
            save(name.trim());
          }}
        >
          <label className="field grow">
            <span>Save as (path on the virtual disk)</span>
            <input className="input mono" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <Button kind="primary" type="submit" disabled={!name.trim()}>
            Save
          </Button>
          <Button onClick={() => setAsking(null)}>Cancel</Button>
        </form>
      )}
      {asking === 'open' && (
        <div className="toolbar bar">
          <div className="grow">
            <Select
              label={dirty ? 'Open a file. Unsaved changes here will be lost' : 'Open a file'}
              value=""
              onChange={(p) => p && void open(p)}
              options={[
                { value: '', label: 'Choose…' },
                ...list.map((f) => ({ value: f.path, label: f.path })),
              ]}
            />
          </div>
          <Button onClick={() => setAsking(null)}>Cancel</Button>
        </div>
      )}
      <textarea
        className="editor-area mono"
        aria-label="Document text"
        spellCheck={false}
        value={text}
        onChange={(e) => edit(e.target.value)}
      />
      <div className="statusbar small" role="status">
        <span className={message?.bad && !stage ? 'bad-text' : ''}>
          {stage ?? message?.text ?? (dirty ? 'Unsaved changes' : (path ?? 'New document'))}
        </span>
        {stage && !playing && (
          <Button small onClick={() => void call('play', { playing: true })}>
            Run the simulation
          </Button>
        )}
        <span className="grow" />
        <span className="mono muted">
          {plural(text.split(/\s+/).filter(Boolean).length, 'word')}, {plural(text.length, 'character')}
        </span>
      </div>
    </div>
  );
}
