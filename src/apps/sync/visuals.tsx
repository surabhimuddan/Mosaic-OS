import type { ReactNode } from 'react';
import {
  regionOf,
  type VmProblem,
  type VmState,
} from '../../kernel/synchronization/ConcurrencyVM';
import { Cell } from '../../ui/charts';
import { hue } from '../../ui/format';

interface V {
  p: VmProblem;
  s: VmState;
}

const soft = (c: string) => `color-mix(in srgb, ${c} 32%, var(--window))`;

function Token({
  x,
  y,
  i,
  label,
  dim,
  r = 17,
}: {
  x: number;
  y: number;
  i: number;
  label: string;
  dim?: boolean;
  r?: number;
}) {
  return (
    <g
      className="token"
      style={{ transform: `translate(${x}px, ${y}px)` }}
      opacity={dim ? 0.5 : 1}
    >
      <circle r={r} fill={soft(hue(i))} stroke={hue(i)} strokeWidth={2} />
      <text textAnchor="middle" dy={4.5} className="strong">
        {label}
      </text>
    </g>
  );
}

const short = (name: string) => name.replace(/^([A-Z])[a-z]+ (\d+)$/, '$1$2');

export function RaceDesk({ p, s }: V) {
  const box = (
    x: number,
    title: string,
    value: ReactNode,
    color: string,
    note: string,
  ) => (
    <g transform={`translate(${x},22)`}>
      <rect
        width={140}
        height={104}
        fill={soft(color)}
        stroke={color}
        strokeWidth={2}
      />
      <text x={70} y={22} textAnchor="middle" className="strong">
        {title}
      </text>
      <text x={70} y={68} textAnchor="middle" className="big">
        {value}
      </text>
      <text x={70} y={92} textAnchor="middle">
        {note}
      </text>
    </g>
  );
  const last = s.last?.text.includes('counter') ? s.last : null;
  const reading = last?.text.startsWith('r =');
  return (
    <svg
      viewBox="0 0 560 150"
      role="img"
      aria-label={`Shared counter ${s.shared.counter}. ${s.threads.map((t, i) => `${p.threads[i].name} register ${t.regs.r ?? 'unset'}`).join(', ')}`}
    >
      {box(
        10,
        `${p.threads[0].name} register r`,
        s.threads[0].regs.r ?? '–',
        hue(0),
        'private',
      )}
      {box(210, 'counter', s.shared.counter, 'var(--c0)', 'shared memory')}
      {box(
        410,
        `${p.threads[1].name} register r`,
        s.threads[1].regs.r ?? '–',
        hue(1),
        'private',
      )}
      {last && (
        <g
          transform={
            last.thread === 0 ? undefined : 'translate(560,0) scale(-1,1)'
          }
          stroke={hue(last.thread)}
          fill={hue(last.thread)}
          strokeWidth={3}
        >
          <line x1={157} x2={203} y1={74} y2={74} />
          <path
            d={reading ? 'M154 74 l10 -6 v12 z' : 'M206 74 l-10 -6 v12 z'}
            strokeWidth={0}
          />
        </g>
      )}
    </svg>
  );
}

const ROOMS = [
  ['remainder', 'Remainder'],
  ['entry', 'Entry section'],
  ['critical', 'Critical section'],
  ['exit', 'Exit section'],
] as const;

export function Sections({ p, s }: V) {
  const spot = (i: number) => {
    const r = regionOf(p, s, i);
    return r === null ? 4 : ROOMS.findIndex(([id]) => id === r);
  };
  const inside = p.threads.filter((_, i) => spot(i) === 2).length;
  return (
    <svg
      viewBox="0 0 560 140"
      role="img"
      aria-label={p.threads
        .map((t, i) => `${t.name}: ${ROOMS[spot(i)]?.[1] ?? 'finished'}`)
        .join('; ')}
    >
      {ROOMS.map(([id, label], k) => (
        <g key={id} transform={`translate(${8 + k * 114},14)`}>
          <rect
            width={108}
            height={112}
            fill={
              id === 'critical'
                ? inside > 1
                  ? 'var(--bad-soft)'
                  : 'var(--warn-soft)'
                : 'var(--sunken)'
            }
            stroke={
              id === 'critical'
                ? inside > 1
                  ? 'var(--coral)'
                  : 'var(--amber)'
                : 'var(--border-strong)'
            }
            strokeWidth={id === 'critical' ? 2 : 1}
          />
          <text
            x={54}
            y={20}
            textAnchor="middle"
            className={id === 'critical' ? 'strong' : ''}
          >
            {label}
          </text>
        </g>
      ))}
      <text x={508} y={34} textAnchor="middle">
        Finished
      </text>
      {p.threads.map((t, i) => (
        <Token
          key={t.name}
          x={spot(i) === 4 ? 508 : 62 + spot(i) * 114}
          y={62 + i * 40}
          i={i}
          label={short(t.name)}
        />
      ))}
    </svg>
  );
}

export function PetersonGate({ p, s }: V) {
  const turn = s.shared.turn as number | undefined;
  const pos = (i: number) => {
    const r = regionOf(p, s, i);
    const x =
      r === 'critical'
        ? 280
        : r === null
          ? i
            ? 520
            : 40
          : r === 'exit'
            ? i
              ? 365
              : 195
            : s.threads[i].pc === 0
              ? i
                ? 480
                : 80
              : i
                ? 410
                : 150;
    return x;
  };
  const both = [0, 1].every((i) => regionOf(p, s, i) === 'critical');
  return (
    <svg
      viewBox="0 0 560 170"
      role="img"
      aria-label={`flag 0 ${s.shared.flag0 ? 'up' : 'down'}, flag 1 ${s.shared.flag1 ? 'up' : 'down'}${turn === undefined ? '' : `, turn ${turn}`}`}
    >
      <rect
        x={225}
        y={82}
        width={110}
        height={74}
        fill={both ? 'var(--bad-soft)' : 'var(--warn-soft)'}
        stroke={both ? 'var(--coral)' : 'var(--amber)'}
        strokeWidth={2}
      />
      <text x={280} y={150} textAnchor="middle">
        critical section
      </text>
      {[0, 1].map((i) => {
        const up = s.shared[`flag${i}`] === 1;
        const x = i ? 445 : 115;
        return (
          <g key={i} transform={`translate(${x},16)`}>
            <line
              x1={0}
              x2={0}
              y1={0}
              y2={58}
              stroke="var(--text-2)"
              strokeWidth={3}
            />
            <path
              d="M0 0 h34 l-8 9 l8 9 h-34 z"
              transform={up ? 'translate(1,0)' : 'translate(1,38)'}
              fill={up ? hue(i) : 'none'}
              stroke={hue(i)}
              strokeWidth={2}
            />
            <text x={-8} y={14} textAnchor="end">
              flag[{i}] = {up ? 'true' : 'false'}
            </text>
          </g>
        );
      })}
      {turn !== undefined && (
        <g transform="translate(280,44)">
          <rect
            x={-52}
            y={-24}
            width={104}
            height={34}
            fill={soft(hue(turn))}
            stroke={hue(turn)}
            strokeWidth={2}
          />
          <text textAnchor="middle" y={-2} className="strong">
            turn = {turn}
          </text>
        </g>
      )}
      <line x1={10} x2={225} y1={128} y2={128} stroke="var(--border-strong)" />
      <line x1={335} x2={550} y1={128} y2={128} stroke="var(--border-strong)" />
      {[0, 1].map((i) => (
        <Token
          key={i}
          x={pos(i) + (both ? (i ? 22 : -22) : 0)}
          y={110}
          i={i}
          label={`P${i}`}
        />
      ))}
    </svg>
  );
}

export function BufferBelt({ p, s }: V) {
  const { capacity, items } = s.buffers.buffer;
  const side = (word: string) =>
    p.threads
      .map((t, i) => ({ t, i, st: s.threads[i] }))
      .filter(({ t }) => t.name.startsWith(word));
  const col = (word: string) => (
    <div className="stack tight">
      {side(word).map(({ t, i, st }) => (
        <span
          key={t.name}
          className="vm-actor"
          style={{ ['--cell' as string]: hue(i) }}
        >
          <strong>{t.name}</strong>
          <small>
            {st.status === 'blocked'
              ? `sleeps on ${st.on}`
              : st.status === 'done'
                ? 'finished'
                : regionOf(p, s, i) === 'critical'
                  ? 'at the buffer'
                  : 'running'}
          </small>
        </span>
      ))}
    </div>
  );
  return (
    <div className="belt">
      {col('Producer')}
      <div className="stack tight">
        <div
          className="cells"
          role="img"
          aria-label={`Buffer holds ${items.length} of ${capacity} items: ${items.join(', ') || 'empty'}`}
        >
          {Array.from({ length: capacity }, (_, k) => (
            <Cell
              key={k}
              size={52}
              state={items[k] === undefined ? 'free' : undefined}
              color={
                items[k] === undefined
                  ? undefined
                  : hue(Math.floor(items[k] / 10))
              }
            >
              {items[k] ?? ''}
              <small>{k === 0 ? 'next out' : `slot ${k}`}</small>
            </Cell>
          ))}
        </div>
        <span className="small muted">
          {items.length} of {capacity} slots used
        </span>
      </div>
      {col('Consumer')}
    </div>
  );
}

export function ReadingRoom({ p, s }: V) {
  const at = p.threads.map((t, i) => ({
    t,
    i,
    reg: regionOf(p, s, i),
    st: s.threads[i],
  }));
  const zone = (f: (x: (typeof at)[number]) => boolean) => at.filter(f);
  const inside = zone((x) => x.reg === 'critical');
  const queue = zone((x) => x.st.status === 'blocked');
  const away = zone((x) => x.reg !== 'critical' && x.st.status !== 'blocked');
  const row = (list: typeof at, x: number, y: number, w: number) =>
    list.map(({ t, i, st }, k) => (
      <Token
        key={t.name}
        x={x + (k + 0.5) * Math.min(44, w / Math.max(1, list.length))}
        y={y}
        i={i}
        label={short(t.name)}
        dim={st.status === 'done'}
      />
    ));
  const writing = inside.some((x) => x.t.name.startsWith('Writer'));
  return (
    <svg
      viewBox="0 0 560 170"
      role="img"
      aria-label={`In the room: ${inside.map((x) => x.t.name).join(', ') || 'nobody'}. Waiting: ${queue.map((x) => x.t.name).join(', ') || 'nobody'}.`}
    >
      <rect
        x={300}
        y={12}
        width={250}
        height={148}
        fill={writing ? 'var(--warn-soft)' : 'var(--sunken)'}
        stroke="var(--border-strong)"
        strokeWidth={2}
      />
      <text x={425} y={32} textAnchor="middle" className="strong">
        {writing
          ? 'Being written'
          : inside.length
            ? `Being read by ${inside.length}`
            : 'Data, nobody inside'}
      </text>
      <g transform="translate(398,112)">
        <path
          d="M0 0 q14 -8 27 0 q13 -8 27 0 v28 q-14 -7 -27 0 q-13 -7 -27 0 z"
          fill="var(--window)"
          stroke="var(--text-2)"
          strokeWidth={2}
        />
        <line
          x1={27}
          x2={27}
          y1={0}
          y2={28}
          stroke="var(--text-2)"
          strokeWidth={2}
        />
      </g>
      {row(inside, 310, 72, 230)}
      <text x={10} y={26}>
        Waiting at the door
      </text>
      {row(queue, 10, 52, 270)}
      <text x={10} y={106}>
        Elsewhere
      </text>
      {row(away, 10, 134, 270)}
    </svg>
  );
}

export function DiningTable({ p, s, n }: V & { n: number }) {
  const C = 150;
  const spot = (k: number, r: number): [number, number] => {
    const a = (2 * Math.PI * k) / n - Math.PI / 2;
    return [C + r * Math.cos(a), C + r * Math.sin(a)];
  };
  const status = (i: number) => {
    const t = s.threads[i];
    const reg = regionOf(p, s, i);
    return t.status === 'done'
      ? 'done'
      : reg === 'critical'
        ? 'eating'
        : t.status === 'blocked'
          ? 'waiting'
          : reg === 'remainder'
            ? 'thinking'
            : 'reaching';
  };
  return (
    <svg
      viewBox="0 0 440 300"
      className="dining"
      role="img"
      aria-label={p.threads
        .map((t, i) => `${t.name} is ${status(i)}`)
        .join('; ')}
    >
      <circle
        cx={C}
        cy={C}
        r={92}
        fill="var(--elevated)"
        stroke="var(--border-strong)"
        strokeWidth={3}
      />
      <circle
        cx={C}
        cy={C}
        r={22}
        fill={soft('var(--c4)')}
        stroke="var(--c4)"
        strokeWidth={2}
      />
      {Array.from({ length: n }, (_, f) => {
        const owner = s.mutexes[`fork${f}`].owner;
        const [x, y] =
          owner === null
            ? spot(f - 0.5, 72)
            : spot(owner === f ? f - 0.2 : owner + 0.2, 84);
        const angle = ((owner === null ? f - 0.5 : owner) * 360) / n;
        return (
          <g
            key={f}
            className="token"
            style={{
              transform: `translate(${x}px, ${y}px) rotate(${angle}deg)`,
            }}
          >
            <path
              d="M0 14 V-4 M-5 -14 v7 q0 4 5 4 q5 0 5 -4 v-7 M0 -14 v9"
              fill="none"
              stroke={owner === null ? 'var(--text)' : hue(owner)}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
            <title>{`Fork ${f}: ${owner === null ? 'on the table' : `held by philosopher ${owner}`}`}</title>
          </g>
        );
      })}
      {Array.from({ length: n }, (_, i) => {
        const [x, y] = spot(i, 122);
        const [px, py] = spot(i, 58);
        const st = status(i);
        return (
          <g key={i}>
            <circle
              cx={px}
              cy={py}
              r={12}
              fill={st === 'eating' ? hue(i) : 'var(--window)'}
              stroke={hue(i)}
              strokeWidth={2}
            />
            <Token x={x} y={y} i={i} label={`P${i}`} dim={st === 'done'} />
          </g>
        );
      })}
      {Array.from({ length: n }, (_, i) => (
        <g key={i} transform={`translate(312,${36 + i * 32})`}>
          <rect width={11} height={11} y={-10} fill={hue(i)} />
          <text x={18}>
            P{i} {status(i)}
          </text>
        </g>
      ))}
    </svg>
  );
}
