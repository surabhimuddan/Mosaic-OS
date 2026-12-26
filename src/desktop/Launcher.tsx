import { useLayoutEffect, useRef, useState } from 'react';
import { useUi } from '../stores/ui';
import { PixelIcon } from './PixelIcon';
import { openApp } from './controller';
import { APPS } from './registry';

const GROUPS = ['Learn', 'Labs', 'System', 'Everyday'] as const;

export function Launcher() {
  const open = useUi((s) => s.launcher);
  return open ? <LauncherPanel /> : null;
}

function LauncherPanel() {
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const close = () => useUi.setState({ launcher: false });
  const q = query.trim().toLowerCase();
  const matches = APPS.filter(
    (a) =>
      !q ||
      `${a.title} ${a.description} ${a.keywords ?? ''}`
        .toLowerCase()
        .includes(q),
  );
  // title matches win over descriptions and keywords
  const best =
    matches.find((a) => a.title.toLowerCase().includes(q)) ?? matches[0];
  const launch = (id: string) => {
    close();
    openApp(id);
  };
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector('input')?.focus();
    const outside = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!ref.current?.contains(t) && !t.closest('.brand-btn')) close();
    };
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <div
      ref={ref}
      className="launcher"
      role="dialog"
      aria-label="Launcher"
      onKeyDown={(e) => {
        if (e.key === 'Escape') return close();
        const items = [
          ...ref.current!.querySelectorAll<HTMLElement>('input, .launch-item'),
        ];
        const i = items.indexOf(document.activeElement as HTMLElement);
        const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        items[(i + d + items.length) % items.length].focus();
      }}
    >
      <input
        className="input"
        placeholder="Search apps and topics, e.g. banker"
        aria-label="Search apps"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && best && launch(best.id)}
      />
      <div className="launch-list">
        {GROUPS.map((g) => {
          const items = matches.filter((a) => a.group === g);
          return (
            items.length > 0 && (
              <section key={g}>
                <h3>{g}</h3>
                {items.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="launch-item"
                    onClick={() => launch(a.id)}
                  >
                    <PixelIcon name={a.id} size={28} />
                    <span>
                      <strong>{a.title}</strong>
                      <small>{a.description}</small>
                    </span>
                  </button>
                ))}
              </section>
            )
          );
        })}
        {!matches.length && <p className="empty">No app matches “{query}”.</p>}
      </div>
    </div>
  );
}
