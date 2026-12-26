import { FolderOpen, Redo2, Save, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { guardWindow } from '../../desktop/controller';
import type { AppProps } from '../../desktop/registry';
import type { Instr } from '../../kernel/core/types';
import { MAX_TEXT } from '../../kernel/core/Commands';
import { call, sendInput, useKernel } from '../../stores/kernel';
import { confirm } from '../../stores/ui';
import { setParams, setTitle } from '../../stores/windows';
import { Button, IconButton, Select } from '../../ui/controls';
import {
  baseName,
  dirName,
  normalizePath,
} from '../../kernel/filesystem/VirtualFileSystem';
import { plural } from '../../ui/format';

interface Job {
  path: string;
  text: string;
  after: number;
  epoch: number;
  // newest log entry when the kernel accepted the work
  sent: number | null;
}

const MERGE_MS = 500;

export default function EditorApp({ windowId, pid, params, act }: AppProps) {
  const [path, setPath] = useState<string | null>(params.path ?? null);
  const [history, setHistory] = useState<{ items: string[]; at: number }>({
    items: [''],
    at: 0,
  });
  const [saved, setSaved] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [message, setMessage] = useState<{
    text: string;
    bad?: boolean;
  } | null>(null);
  const [asking, setAsking] = useState<'save' | 'open' | null>(null);
  const [name, setName] = useState('/home/untitled.txt');
  const lastEdit = useRef(0);
  const nodes = useKernel((s) => s.fs);
  const playing = useKernel((s) => s.playing);
  const log = useKernel((s) => s.log);
  const epoch = useKernel((s) => s.epoch);
  // newest log entry once the process is idle again, -1 while busy
  const idleAt = useKernel((s) =>
    s.live?.processes.find((p) => p.pid === pid)?.threads[0].wait?.reason ===
    'input'
      ? s.live.logSeq
      : -1,
  );
  const text = history.items[history.at];
  const dirty = text !== saved;

  const open = useCallback(
    async (p: string) => {
      try {
        const content = await call('readFile', { path: p });
        act(`open ${p}`, [
          { op: 'OPEN', path: p },
          { op: 'READ' },
          { op: 'CLOSE' },
        ]);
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

  // only load once: after a reboot the window gets a new process, and loading
  // again would lose unsaved text
  const started = pid !== null;
  const loaded = useRef(false);
  useEffect(() => {
    if (!started || loaded.current) return;
    loaded.current = true;
    if (params.path) void open(params.path);
  }, [params.path, started, open]);

  // the desktop finds the window of a file by this param
  useEffect(() => {
    if (path) setParams(windowId, { path });
  }, [windowId, path]);

  useEffect(
    () =>
      setTitle(
        windowId,
        `${path ? baseName(path) : 'Untitled'}${dirty ? ' *' : ''} – Text Editor`,
      ),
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

  // saved when the kernel says so, not when the button is pressed
  let stage: string | null = null;
  let result: { ok: boolean; text: string } | null = null;
  if (job && job.epoch !== epoch)
    result = {
      ok: false,
      text: 'Not saved: the machine restarted before the save finished. Save again.',
    };
  else if (job) {
    const mine = log.filter((e) => e.seq > job.after && e.pid === pid);
    const failed = mine.find(
      (e) =>
        e.type === 'SYSTEM_CALL' &&
        (e.resource === 'open' || e.resource === 'write') &&
        String(e.data?.ret).startsWith('-1'),
    );
    const written = mine.find(
      (e) => e.type === 'FILE_WRITTEN' && e.resource === job.path,
    );
    // skip the close of an earlier read of the same file
    const closed =
      written &&
      mine.find(
        (e) =>
          e.type === 'FILE_CLOSED' &&
          e.resource === job.path &&
          e.seq > written.seq,
      );
    if (failed)
      result = {
        ok: false,
        text: `Not saved: ${String(failed.data!.ret).replace(/^-1 \(|\)$/g, '')}`,
      };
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
    if (finished.result.ok) {
      setSaved(finished.job.text);
      setPath(finished.job.path);
    }
  }

  // on a busy machine the save events can drop out of the log, so going idle
  // also counts as done
  const unseen = job?.sent != null && !result && idleAt > job.sent ? job : null;
  useEffect(() => {
    if (!unseen) return;
    let alive = true;
    const end = (content: string | null) => {
      if (!alive) return;
      const ok = content === unseen.text;
      setJob(null);
      setMessage(
        ok
          ? { text: 'Saved' }
          : { text: 'Not saved: the disk holds something else.', bad: true },
      );
      if (!ok) return;
      setSaved(unseen.text);
      setPath(unseen.path);
    };
    call('readFile', { path: unseen.path }).then(end, () => end(null));
    return () => {
      alive = false;
    };
  }, [unseen]);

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
    setHistory((h) => ({
      ...h,
      at: Math.max(0, Math.min(h.at + d, h.items.length - 1)),
    }));
  };

  const files = nodes.filter((f) => f.type === 'file');
  const onDisk = files.some((f) => f.path === path);
  const canSave = started && !pending && (dirty || path === null || !onDisk);

  const askName = () => {
    setName(path ?? '/home/untitled.txt');
    setAsking('save');
  };
  const save = async (target: string) => {
    if (pid === null || pending) return;
    setAsking(null);
    if (text.length > MAX_TEXT)
      return setMessage({
        text: `Not saved: the text has ${text.length} characters, and a file can hold ${MAX_TEXT}.`,
        bad: true,
      });
    setMessage(null);
    const newest = () => useKernel.getState().live?.logSeq ?? 0;
    const fresh: Job = {
      path: target,
      text,
      after: newest(),
      epoch,
      sent: null,
    };
    setJob(fresh);
    const work: Instr[] = [
      { op: 'COMPUTE', ms: 1 },
      { op: 'OPEN', path: target, create: true },
      { op: 'WRITE', content: text },
      { op: 'CLOSE' },
    ];
    const r = await sendInput(pid, `save ${target}`, work).catch(
      (e: Error) => ({
        ok: false as const,
        error: e.message,
      }),
    );
    if (r.ok)
      return setJob((j) => (j === fresh ? { ...j, sent: newest() } : j));
    setJob(null);
    setMessage({ text: `Not saved: ${r.error}`, bad: true });
  };
  const saveAs = () => {
    // relative to the folder of the open file
    const target = normalizePath(name.trim(), path ? dirName(path) : '/home');
    if (target === path || !files.some((f) => f.path === target))
      return void save(target);
    confirm({
      title: `Replace ${baseName(target)}?`,
      body: `${target} already exists. Its contents will be replaced by this text.`,
      confirm: 'Replace',
      danger: true,
      onConfirm: () => void save(target),
    });
  };
  const askOpen = (p: string) => {
    if (!dirty) return void open(p);
    confirm({
      title: 'Discard your changes?',
      body: `${path ? baseName(path) : 'This document'} has changes that have not been saved.`,
      confirm: 'Discard and open',
      danger: true,
      onConfirm: () => void open(p),
    });
  };

  return (
    <div
      className="app"
      onKeyDown={(e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const k = e.key.toLowerCase();
        const run =
          k === 's'
            ? () => {
                if (pending) return;
                if (e.shiftKey || !path) askName();
                else if (canSave) void save(path);
              }
            : k === 'o'
              ? () => !pending && setAsking('open')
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
          disabled={!canSave}
          onClick={() => (path ? void save(path) : askName())}
          title="Save (Ctrl+S)"
        >
          <Save size={15} /> Save
        </Button>
        <Button disabled={!started || pending} onClick={askName}>
          Save as
        </Button>
        <Button
          disabled={pending}
          onClick={() => setAsking('open')}
          title="Open (Ctrl+O)"
        >
          <FolderOpen size={15} /> Open
        </Button>
        <span className="grow" />
        <IconButton
          label="Undo"
          disabled={history.at === 0}
          onClick={() => move(-1)}
        >
          <Undo2 size={15} />
        </IconButton>
        <IconButton
          label="Redo"
          disabled={history.at === history.items.length - 1}
          onClick={() => move(1)}
        >
          <Redo2 size={15} />
        </IconButton>
      </div>
      {asking === 'save' && (
        <form
          className="toolbar bar"
          onSubmit={(e) => {
            e.preventDefault();
            saveAs();
          }}
        >
          <label className="field grow">
            <span>Save as (path on the virtual disk)</span>
            <input
              className="input mono"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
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
              label="Open a file"
              value=""
              onChange={(p) => p && askOpen(p)}
              options={[
                { value: '', label: 'Choose…' },
                ...files.map((f) => ({ value: f.path, label: f.path })),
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
          {stage ??
            message?.text ??
            (dirty ? 'Unsaved changes' : (path ?? 'New document'))}
        </span>
        {stage && !playing && (
          <Button
            small
            onClick={() =>
              void call('play', { playing: true }).catch(() => undefined)
            }
          >
            Run the simulation
          </Button>
        )}
        <span className="grow" />
        <span className="mono muted">
          {plural(text.split(/\s+/).filter(Boolean).length, 'word')},{' '}
          {plural(text.length, 'character')}
        </span>
      </div>
    </div>
  );
}
