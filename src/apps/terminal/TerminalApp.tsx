import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { closeWindow } from '../../desktop/controller';
import type { AppProps } from '../../desktop/registry';
import { call, useKernel } from '../../stores/kernel';

interface Line {
  id: number;
  kind: 'in' | 'out' | 'err';
  text: string;
}

let nextId = 1;
const line = (kind: Line['kind'], text: string): Line => ({
  id: nextId++,
  kind,
  text,
});

export default function TerminalApp({ windowId, pid, act }: AppProps) {
  const [lines, setLines] = useState<Line[]>(() => [
    line(
      'out',
      'MOSAIC shell. Commands act on the simulated machine only. Type "help".',
    ),
  ]);
  const [cwd, setCwd] = useState('/home');
  const [text, setText] = useState('');
  const [past, setPast] = useState<string[]>([]);
  const [at, setAt] = useState<number | null>(null);
  const [names, setNames] = useState<string[]>([]);
  // a reboot starts a new shell in its home directory
  const epoch = useKernel((s) => s.epoch);
  const [shellOf, setShellOf] = useState(epoch);
  if (shellOf !== epoch) {
    setShellOf(epoch);
    setCwd('/home');
    if (lines.length > 1)
      setLines((l) =>
        [
          ...l,
          line('out', 'The machine restarted. This is a new shell.'),
        ].slice(-1000),
      );
  }
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(
    () => void call('commandNames', {}).then(setNames, () => undefined),
    [],
  );
  useEffect(() => {
    // newer browsers return a promise here, don't return it from the effect
    void end.current?.scrollIntoView({ block: 'end' });
  }, [lines]);
  useLayoutEffect(() => input.current?.focus({ preventScroll: true }), []);

  const submit = async () => {
    const cmd = text;
    setText('');
    setAt(null);
    setLines((l) => [...l, line('in', `${cwd} $ ${cmd}`)].slice(-1000));
    if (!cmd.trim()) return;
    setPast((p) => [...p, cmd].slice(-200));
    try {
      const r = await call('shell', {
        term: windowId,
        pid: pid ?? 1,
        line: cmd,
        date: new Date().toString(),
      });
      if (r.action === 'exit') return closeWindow(windowId);
      act(`command "${cmd.trim().split(/\s+/)[0]}"`, [
        { op: 'COMPUTE', ms: 1 },
      ]);
      if (r.action === 'clear') return setLines([]);
      setCwd(r.cwd);
      setLines((l) =>
        [...l, ...r.output.map((t) => line(r.error ? 'err' : 'out', t))].slice(
          -1000,
        ),
      );
    } catch (e) {
      setLines((l) => [...l, line('err', (e as Error).message)]);
    }
  };

  const recall = (d: -1 | 1) => {
    const i = Math.max(0, Math.min((at ?? past.length) + d, past.length));
    setAt(i);
    setText(past[i] ?? '');
  };

  return (
    <div
      className="terminal mono"
      onClick={() =>
        !getSelection()?.toString() &&
        input.current?.focus({ preventScroll: true })
      }
    >
      <div role="log" aria-label="Terminal output" aria-live="polite">
        {lines.map((l) => (
          <div key={l.id} className={l.kind}>
            {l.text || '\u00a0'}
          </div>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor={`${windowId}-in`}>{cwd} $</label>
        <input
          id={`${windowId}-in`}
          ref={input}
          value={text}
          aria-label="Command"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              recall(e.key === 'ArrowUp' ? -1 : 1);
            } else if (
              e.key === 'Tab' &&
              !e.shiftKey &&
              text &&
              !text.includes(' ')
            ) {
              const hits = names.filter((n) => n.startsWith(text));
              if (!hits.length) return;
              e.preventDefault();
              if (hits.length === 1) setText(`${hits[0]} `);
              else setLines((l) => [...l, line('out', hits.join('  '))]);
            } else if (e.ctrlKey && e.key.toLowerCase() === 'l') {
              e.preventDefault();
              setLines([]);
            }
          }}
        />
      </form>
      <div ref={end} />
    </div>
  );
}
