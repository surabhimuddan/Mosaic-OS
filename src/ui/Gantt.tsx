import { Download, Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import { useRef, useState } from 'react';
import type { GanttSegment } from '../kernel/metrics/Timeline';
import { Button, IconButton, Segmented } from './controls';
import { exportChart } from './exportSvg';
import { num, procColor } from './format';
import { useWidth } from './useSize';

export interface GanttMarker {
  time: number;
  pid: number | null;
  kind: 'arrival' | 'completion' | 'preemption' | 'fault' | 'io';
  label: string;
}

const MARKS: Record<GanttMarker['kind'], { glyph: string; name: string }> = {
  arrival: { glyph: 'M-4,-5 L4,-5 L0,1 Z', name: 'arrival' },
  completion: { glyph: 'M-4,-5 h8 v7 h-8 Z', name: 'completion' },
  preemption: { glyph: 'M-4,-5 L4,2 M4,-5 L-4,2', name: 'preemption' },
  fault: { glyph: 'M0,-6 L4,-1.5 L0,3 L-4,-1.5 Z', name: 'page fault' },
  io: {
    glyph: 'M-3.5,-1.5 a3.5,3.5 0 1,0 7,0 a3.5,3.5 0 1,0 -7,0',
    name: 'I/O',
  },
};

interface Props {
  segments: GanttSegment[];
  end: number;
  start?: number;
  playhead?: number;
  markers?: GanttMarker[];
  selected?: GanttSegment | null;
  onSelect?: (s: GanttSegment) => void;
  focusPid?: number | null;
  name?: string;
  height?: number;
  compact?: boolean;
  color?: (pid: number) => string;
}

const nice = (span: number, px: number): number => {
  const raw = (span / px) * 64;
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  return [1, 2, 5, 10].map((k) => k * p).find((k) => k >= raw) ?? raw;
};

export function Gantt({
  segments,
  end,
  start = 0,
  playhead,
  markers = [],
  selected,
  onSelect,
  focusPid,
  name = 'gantt',
  compact,
  color = procColor,
}: Props) {
  const [box, width] = useWidth<HTMLDivElement>();
  const svg = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const [lanes, setLanes] = useState<'cpu' | 'process'>('cpu');
  const [tip, setTip] = useState<{
    x: number;
    y: number;
    s: GanttSegment;
  } | null>(null);
  const span = Math.max(1, end - start);
  const pids = [
    ...new Map(
      segments.filter((s) => s.pid !== null).map((s) => [s.pid!, s.name]),
    ).entries(),
  ].sort(([a], [b]) => a - b);
  const cpus = [...new Set(segments.map((s) => s.cpu))].sort();
  const byProcess = lanes === 'process';
  const rows = byProcess
    ? pids.map(([pid, n]) => ({ key: pid, label: n.replace(/ \(.*\)$/, '') }))
    : (cpus.length ? cpus : [0]).map((c) => ({ key: c, label: `CPU ${c}` }));
  const left = compact
    ? 0
    : Math.min(110, Math.max(46, ...rows.map((r) => r.label.length * 7 + 12)));
  const plot = Math.max(120, (width - left - 14) * zoom);
  const x = (t: number) => left + ((t - start) / span) * plot;
  const rowH = byProcess ? 26 : compact ? 34 : 44;
  const top = markers.length ? 20 : 8;
  const h = top + Math.max(1, rows.length) * rowH + 22;
  const tick = nice(span, plot);
  const ticks: number[] = [];
  for (let t = Math.ceil(start / tick) * tick; t <= end + 1e-9; t += tick)
    ticks.push(t);
  const shown = markers.filter((m) => m.time >= start && m.time <= end);

  return (
    <div className="stack tight">
      {!compact && (
        <div className="row spread">
          <Segmented
            label="Lanes"
            value={lanes}
            onChange={setLanes}
            options={[
              { value: 'cpu', label: 'By CPU' },
              { value: 'process', label: 'By process' },
            ]}
          />
          <div className="row">
            <IconButton
              label="Zoom out"
              disabled={zoom <= 1}
              onClick={() => setZoom((z) => Math.max(1, z / 1.6))}
            >
              <ZoomOut size={15} />
            </IconButton>
            <IconButton
              label="Fit"
              disabled={zoom === 1}
              onClick={() => setZoom(1)}
            >
              <Maximize size={15} />
            </IconButton>
            <IconButton
              label="Zoom in"
              disabled={zoom >= 24}
              onClick={() => setZoom((z) => Math.min(24, z * 1.6))}
            >
              <ZoomIn size={15} />
            </IconButton>
            {(['svg', 'png'] as const).map((f) => (
              <Button
                key={f}
                disabled={!segments.length}
                onClick={() =>
                  svg.current && void exportChart(svg.current, name, f)
                }
              >
                <Download size={14} /> {f.toUpperCase()}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="chart" ref={box} onMouseLeave={() => setTip(null)}>
        <div
          style={{ overflowX: zoom > 1 ? 'auto' : 'hidden' }}
          tabIndex={zoom > 1 ? 0 : undefined}
        >
          <svg
            ref={svg}
            width={left + plot + 14}
            height={h}
            role={onSelect ? 'group' : 'img'}
            aria-label={`Gantt chart, ${segments.filter((s) => s.kind === 'run').length} CPU intervals from ${start} to ${end} ms`}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={x(t)}
                  x2={x(t)}
                  y1={top}
                  y2={h - 18}
                  stroke="var(--border)"
                  strokeOpacity={0.6}
                />
                <text x={x(t)} y={h - 5} textAnchor="middle">
                  {t}
                </text>
              </g>
            ))}
            {!compact &&
              rows.map((r, i) => (
                <text
                  key={r.key}
                  className="label"
                  x={0}
                  y={top + i * rowH + rowH / 2 + 4}
                >
                  {r.label.length > 14 ? `${r.label.slice(0, 13)}…` : r.label}
                </text>
              ))}
            {segments.map((s) => {
              const row = byProcess
                ? rows.findIndex((r) => r.key === s.pid)
                : cpus.indexOf(s.cpu);
              if (row < 0 || s.end <= start || s.start >= end) return null;
              const x0 = x(Math.max(s.start, start));
              const w = Math.max(
                1,
                x(Math.min(s.end, end)) - x0 - (s.kind === 'run' ? 1 : 0),
              );
              const on =
                selected !== null &&
                selected !== undefined &&
                selected.cpu === s.cpu &&
                selected.start === s.start &&
                selected.kind === s.kind;
              const y = top + row * rowH + 4;
              const bh = rowH - 8;
              const dim =
                focusPid !== null &&
                focusPid !== undefined &&
                s.pid !== focusPid;
              return (
                <g
                  key={`${s.cpu}-${s.start}-${s.kind}-${s.tid}`}
                  opacity={dim ? 0.3 : 1}
                >
                  <rect
                    x={x0}
                    y={s.kind === 'switch' ? y + bh * 0.25 : y}
                    width={w}
                    height={s.kind === 'switch' ? bh * 0.5 : bh}
                    rx={s.kind === 'run' && w > 6 ? 2 : 0}
                    fill={
                      s.kind === 'run'
                        ? color(s.pid!)
                        : s.kind === 'switch'
                          ? 'var(--switch)'
                          : 'var(--idle)'
                    }
                    stroke={on ? 'var(--text)' : 'none'}
                    strokeWidth={2}
                    tabIndex={onSelect && s.kind === 'run' ? 0 : undefined}
                    role={onSelect && s.kind === 'run' ? 'button' : undefined}
                    aria-label={
                      onSelect && s.kind === 'run'
                        ? `${s.name}, ${s.start} to ${s.end} ms`
                        : undefined
                    }
                    style={{
                      cursor:
                        onSelect && s.kind === 'run' ? 'pointer' : undefined,
                    }}
                    onClick={() => s.kind === 'run' && onSelect?.(s)}
                    onKeyDown={(e) =>
                      e.key === 'Enter' && s.kind === 'run' && onSelect?.(s)
                    }
                    onMouseMove={(e) => {
                      const r = box.current!.getBoundingClientRect();
                      setTip({ x: e.clientX - r.left, y: y + bh + 6, s });
                    }}
                  />
                  {s.kind === 'run' && w > s.name.length * 6.8 + 6 && (
                    <text
                      x={x0 + w / 2}
                      y={y + bh / 2 + 4}
                      textAnchor="middle"
                      pointerEvents="none"
                      style={{ fill: '#0b1220', fontWeight: 600 }}
                    >
                      {s.name}
                    </text>
                  )}
                  {s.kind === 'idle' && w > 30 && (
                    <text
                      x={x0 + w / 2}
                      y={y + bh / 2 + 4}
                      textAnchor="middle"
                      pointerEvents="none"
                    >
                      idle
                    </text>
                  )}
                </g>
              );
            })}
            {shown.map((m, i) => (
              <path
                key={i}
                d={MARKS[m.kind].glyph}
                transform={`translate(${x(m.time)},${top - 4})`}
                fill={m.kind === 'preemption' ? 'none' : color(m.pid ?? 0)}
                stroke={
                  m.kind === 'preemption' ? 'var(--coral)' : 'var(--text)'
                }
                strokeWidth={m.kind === 'preemption' ? 1.6 : 0.6}
              >
                <title>{`${m.time} ms: ${m.label}`}</title>
              </path>
            ))}
            {playhead !== undefined && playhead >= start && playhead <= end && (
              <line
                x1={x(playhead)}
                x2={x(playhead)}
                y1={top - 6}
                y2={h - 18}
                stroke="var(--text)"
                strokeWidth={1.5}
              />
            )}
          </svg>
        </div>
        {tip && (
          <div
            className="tip"
            style={{
              left: Math.max(0, Math.min(tip.x, width - 200)),
              top: tip.y,
            }}
          >
            <strong>
              {tip.s.kind === 'run'
                ? tip.s.name
                : tip.s.kind === 'idle'
                  ? 'CPU idle'
                  : 'Context switch'}
            </strong>
            <div className="mono">
              {tip.s.start}–{tip.s.end} ms ({tip.s.end - tip.s.start} ms)
            </div>
            {tip.s.kind === 'run' && (
              <div>
                Stopped: {tip.s.stop}
                {tip.s.remaining !== null &&
                  `, ${num(tip.s.remaining)} ms left`}
              </div>
            )}
          </div>
        )}
      </div>
      {!compact && (
        <div className="legend">
          {pids.map(([pid, n]) => (
            <span key={pid}>
              <i className="swatch" style={{ background: color(pid) }} />
              {n}
            </span>
          ))}
          <span>
            <i
              className="swatch"
              style={{
                background: 'var(--idle)',
                outline: '1px solid var(--border)',
              }}
            />
            idle
          </span>
          {segments.some((s) => s.kind === 'switch') && (
            <span>
              <i
                className="swatch"
                style={{ background: 'var(--switch)', height: 5 }}
              />
              context switch
            </span>
          )}
          {[...new Set(shown.map((m) => m.kind))].map((k) => (
            <span key={k}>
              <svg
                width="12"
                height="12"
                viewBox="-6 -8 12 12"
                aria-hidden="true"
              >
                <path
                  d={MARKS[k].glyph}
                  fill={k === 'preemption' ? 'none' : 'var(--text-2)'}
                  stroke={k === 'preemption' ? 'var(--coral)' : 'none'}
                  strokeWidth={1.6}
                />
              </svg>
              {MARKS[k].name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
