import { useState, type ReactNode } from 'react';
import { niceTop, num } from './format';
import { useWidth } from './useSize';

export interface Series {
  name: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
}

interface LineProps {
  title: string;
  x: number[];
  series: Series[];
  height?: number;
  max?: number;
  format?: (v: number) => string;
  xLabel?: string;
  area?: boolean;
  // steps instead of slopes
  step?: boolean;
  onPick?: (index: number) => void;
}

export function LineChart({
  title,
  x,
  series,
  height = 130,
  max,
  format = num,
  xLabel = 'ms',
  area,
  step,
  onPick,
}: LineProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const all = series.flatMap((s) => s.values.filter((v) => v !== null));
  const top =
    max === undefined
      ? niceTop(Math.max(0, ...all), all.every(Number.isInteger))
      : max || 1;
  const L = 44;
  const R = 10;
  const T = 8;
  const B = 20;
  const x0 = x[0] ?? 0;
  const span = Math.max(1e-9, (x[x.length - 1] ?? 1) - x0);
  const X = (i: number) => L + ((x[i] - x0) / span) * (width - L - R);
  const Y = (v: number) => T + (1 - Math.min(v, top) / top) * (height - T - B);
  const path = (v: (number | null)[]) => {
    let d = '';
    let pen = false;
    v.forEach((y, i) => {
      if (y === null) return void (pen = false);
      if (!pen) d += `M${X(i).toFixed(1)},${Y(y).toFixed(1)}`;
      else
        d += step
          ? `H${X(i).toFixed(1)}V${Y(y).toFixed(1)}`
          : `L${X(i).toFixed(1)},${Y(y).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const move = (clientX: number, el: SVGElement) => {
    const px = clientX - el.getBoundingClientRect().left;
    let best = 0;
    for (let i = 0; i < x.length; i++)
      if (Math.abs(X(i) - px) < Math.abs(X(best) - px)) best = i;
    setAt(best);
  };
  const i = at !== null && at < x.length ? at : null;
  return (
    <figure className="stack tight">
      <figcaption className="row spread">
        <strong className="small">{title}</strong>
        {series.length > 1 && (
          <span className="legend">
            {series.map((s) => (
              <span key={s.name}>
                <svg width="14" height="6" aria-hidden="true">
                  <line
                    x1="0"
                    x2="14"
                    y1="3"
                    y2="3"
                    stroke={s.color}
                    strokeWidth="2.5"
                    strokeDasharray={s.dashed ? '4 3' : undefined}
                  />
                </svg>
                {s.name}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      <div className="chart" ref={ref}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${title}. ${series.map((s) => `${s.name}: latest ${format(s.values.findLast((v) => v !== null) ?? 0)}`).join('; ')}`}
          onPointerMove={(e) => x.length && move(e.clientX, e.currentTarget)}
          onPointerLeave={() => setAt(null)}
          onClick={() => i !== null && onPick?.(i)}
          style={{ cursor: onPick ? 'pointer' : undefined }}
        >
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line
                x1={L}
                x2={width - R}
                y1={Y(top * f)}
                y2={Y(top * f)}
                stroke="var(--border)"
                strokeOpacity={f ? 0.45 : 1}
              />
              <text x={L - 6} y={Y(top * f) + 4} textAnchor="end">
                {format(top * f)}
              </text>
            </g>
          ))}
          {x.length > 1 && (
            <>
              <text x={L} y={height - 5}>
                {num(x0)}
              </text>
              <text x={width - R} y={height - 5} textAnchor="end">
                {num(x[x.length - 1])} {xLabel}
              </text>
            </>
          )}
          {series.map((s) => (
            <g key={s.name}>
              {area && x.length > 1 && (
                <path
                  d={`${path(s.values)}V${Y(0)}H${L}Z`}
                  fill={s.color}
                  fillOpacity={0.16}
                />
              )}
              <path
                d={path(s.values)}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeDasharray={s.dashed ? '5 4' : undefined}
              />
            </g>
          ))}
          {i !== null && (
            <>
              <line
                x1={X(i)}
                x2={X(i)}
                y1={T}
                y2={height - B}
                stroke="var(--text-2)"
              />
              {series.map(
                (s) =>
                  s.values[i] !== null && (
                    <circle
                      key={s.name}
                      cx={X(i)}
                      cy={Y(s.values[i]!)}
                      r={4}
                      fill={s.color}
                      stroke="var(--window)"
                      strokeWidth={2}
                    />
                  ),
              )}
            </>
          )}
        </svg>
        {i !== null && (
          <div
            className="tip"
            style={{
              left: X(i) > width / 2 ? undefined : X(i) + 10,
              right: X(i) > width / 2 ? width - X(i) + 10 : undefined,
              top: 6,
            }}
          >
            <div className="mono">
              {num(x[i])} {xLabel}
            </div>
            {series.map((s) => (
              <div key={s.name}>
                <i className="swatch" style={{ background: s.color }} />{' '}
                {s.name}:{' '}
                <strong>
                  {s.values[i] === null ? '–' : format(s.values[i]!)}
                </strong>
              </div>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}

export function Bars({
  title,
  items,
  format = num,
  best,
}: {
  title: ReactNode;
  items: { label: string; value: number; color?: string; note?: string }[];
  format?: (v: number) => string;
  best?: 'min' | 'max';
}) {
  const top = Math.max(...items.map((i) => i.value), 1e-9);
  const target =
    best && items.length ? Math[best](...items.map((i) => i.value)) : null;
  return (
    <figure className="stack tight">
      <figcaption>
        <strong className="small">{title}</strong>
      </figcaption>
      <div className="bars">
        {items.map((i) => (
          <div key={i.label} className="bar-row" title={i.note}>
            <span className="bar-label">{i.label}</span>
            <span className="bar-track">
              <i
                style={{
                  width: `${(100 * i.value) / top}%`,
                  background: i.color ?? 'var(--c1)',
                }}
              />
            </span>
            <span className="mono">
              {format(i.value)}
              {i.value === target && <span className="best"> best</span>}
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export function Cell({
  children,
  color,
  title,
  state,
  size = 40,
  onClick,
}: {
  children: ReactNode;
  color?: string;
  title?: string;
  state?: 'hit' | 'fault' | 'victim' | 'free' | 'on';
  size?: number;
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      className={`cell ${state ?? ''}`}
      title={title}
      aria-label={onClick ? title : undefined}
      style={{ minWidth: size, height: size, ['--cell' as string]: color }}
      onClick={onClick}
    >
      {children}
    </Tag>
  );
}
