import {
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: 'primary' | 'danger' | 'quiet';
  small?: boolean;
  pressed?: boolean;
};

export function Button({
  kind,
  small,
  pressed,
  className = '',
  ...rest
}: BtnProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={`btn ${kind ?? ''} ${small ? 'small' : ''} ${className}`}
      {...rest}
    />
  );
}

export function IconButton({
  label,
  className = '',
  ...rest
}: BtnProps & { label: string }) {
  return (
    <Button
      aria-label={label}
      title={label}
      className={`icon ${className}`}
      {...rest}
    />
  );
}

// the browser can refuse clipboard access
export function CopyButton({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'refused'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('refused');
    }
  };
  return (
    <Button small onClick={() => void copy()}>
      {state === 'copied'
        ? 'Copied'
        : state === 'refused'
          ? 'Copying was refused: select the text instead'
          : children}
    </Button>
  );
}

export function Field({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <Field label={label}>
      <select
        className="input"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

interface NumberProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}

export function NumberInput({
  label,
  value,
  min,
  max,
  onChange,
  disabled,
}: NumberProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(value);
  const n = Number(text);
  const valid =
    text.trim() !== '' && Number.isInteger(n) && n >= min && n <= max;
  return (
    <input
      className="input num"
      type="number"
      min={min}
      max={max}
      step={1}
      value={text}
      disabled={disabled}
      aria-label={label}
      aria-invalid={!valid}
      title={`${min} to ${max}`}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = Number(e.target.value);
        if (
          e.target.value.trim() !== '' &&
          Number.isInteger(v) &&
          v >= min &&
          v <= max
        )
          onChange(v);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

export const NumberField = (p: NumberProps) => (
  <Field label={p.label}>
    <NumberInput {...p} />
  </Field>
);

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  invalid,
  mono,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  invalid?: boolean;
  mono?: boolean;
}) {
  return (
    <Field label={label}>
      <input
        className={`input ${mono ? 'mono' : ''}`}
        value={value}
        placeholder={placeholder}
        aria-invalid={invalid}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

export function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

function arrowKeys(
  e: KeyboardEvent,
  count: number,
  index: number,
  go: (i: number) => void,
) {
  // Alt+Left is "back" in the browser
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  const next =
    e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? count - 1
        : d
          ? (index + d + count) % count
          : null;
  if (next === null) return;
  e.preventDefault();
  go(next);
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={ref}
      className="segmented"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) =>
        arrowKeys(
          e,
          options.length,
          options.findIndex((o) => o.value === value),
          (i) => {
            onChange(options[i].value);
            (ref.current?.children[i] as HTMLElement | undefined)?.focus();
          },
        )
      }
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({
  label,
  value,
  tabs,
  onChange,
}: {
  label: string;
  value: T;
  tabs: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={ref}
      className="tabs"
      role="tablist"
      aria-label={label}
      onKeyDown={(e) =>
        arrowKeys(
          e,
          tabs.length,
          tabs.findIndex((t) => t.value === value),
          (i) => {
            onChange(tabs[i].value);
            (ref.current?.children[i] as HTMLElement | undefined)?.focus();
          },
        )
      }
    >
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={t.value === value}
          tabIndex={t.value === value ? 0 : -1}
          onClick={() => onChange(t.value)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Panel({
  title,
  actions,
  children,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <header>
        <h3 id={id}>{title}</h3>
        {actions && <div className="row">{actions}</div>}
      </header>
      <div className="body">{children}</div>
    </section>
  );
}

export function Note({
  tone,
  children,
}: {
  tone?: 'good' | 'warn' | 'bad' | 'info';
  children: ReactNode;
}) {
  return <div className={`note ${tone ?? ''}`}>{children}</div>;
}

export function Stats({
  items,
}: {
  items: [label: string, value: ReactNode][];
}) {
  return (
    <dl className="stats">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface Column<T> {
  key: string;
  label: ReactNode;
  num?: boolean;
  cell: (row: T, index: number) => ReactNode;
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  selected,
  onSelect,
  empty,
}: {
  caption?: string;
  columns: Column<T>[];
  rows: T[];
  rowKey?: (r: T, i: number) => string | number;
  selected?: string | number | null;
  onSelect?: (r: T) => void;
  empty?: string;
}) {
  return (
    <div
      className="table-wrap"
      tabIndex={0}
      role="group"
      aria-label={caption ?? 'Table'}
    >
      <table>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={c.num ? 'num' : undefined}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const k = rowKey?.(r, i) ?? i;
            return (
              <tr
                key={k}
                className={`${onSelect ? 'click' : ''} ${selected !== undefined && selected === k ? 'on' : ''}`}
                tabIndex={onSelect ? 0 : undefined}
                aria-selected={onSelect ? selected === k : undefined}
                onClick={onSelect && (() => onSelect(r))}
                onKeyDown={
                  onSelect &&
                  ((e) =>
                    e.key === 'Enter' &&
                    e.target === e.currentTarget &&
                    onSelect(r))
                }
              >
                {columns.map((c) => (
                  <td key={c.key} className={c.num ? 'num' : undefined}>
                    {c.cell(r, i)}
                  </td>
                ))}
              </tr>
            );
          })}
          {!rows.length && (
            <tr>
              <td colSpan={columns.length} className="empty">
                {empty ?? 'Nothing here yet.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Legend({
  items,
}: {
  items: { color: string; label: string }[];
}) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.label}>
          <i className="swatch" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}
