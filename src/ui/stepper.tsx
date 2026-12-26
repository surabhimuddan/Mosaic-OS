import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { IconButton } from './controls';

export interface Stepper {
  index: number;
  count: number;
  playing: boolean;
  go: (i: number) => void;
  // like go, for when the list is about to get longer
  jump: (i: number) => void;
  toggle: () => void;
}

export function useStepper(
  count: number,
  resetKey: unknown,
  start: 'first' | 'last' = 'last',
  interval = 650,
): Stepper {
  const initial = start === 'last' ? count - 1 : 0;
  const [state, setState] = useState({
    key: resetKey,
    index: initial,
    playing: false,
  });
  // reset during render, an old index could be out of range for the new list
  if (state.key !== resetKey)
    setState({ key: resetKey, index: initial, playing: false });
  const index = Math.max(
    0,
    Math.min(state.key === resetKey ? state.index : initial, count - 1),
  );
  const playing = state.playing && index < count - 1;
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(
      () => setState((s) => ({ ...s, index: s.index + 1 })),
      interval,
    );
    return () => clearTimeout(t);
  }, [playing, index, interval]);
  return {
    index,
    count,
    playing,
    go: (i) =>
      setState((s) => ({
        ...s,
        index: Math.max(0, Math.min(i, count - 1)),
        playing: false,
      })),
    jump: (i) => setState((s) => ({ ...s, index: i, playing: false })),
    toggle: () =>
      setState((s) => ({
        ...s,
        playing: !playing,
        index: index >= count - 1 ? 0 : index,
      })),
  };
}

export function StepControls({
  s,
  noun = 'Step',
  extra,
}: {
  s: Stepper;
  noun?: string;
  extra?: React.ReactNode;
}) {
  return (
    <div className="steps" role="group" aria-label={`${noun} controls`}>
      <IconButton label="First" disabled={s.index <= 0} onClick={() => s.go(0)}>
        <ChevronFirst size={16} />
      </IconButton>
      <IconButton
        label="Previous"
        disabled={s.index <= 0}
        onClick={() => s.go(s.index - 1)}
      >
        <ChevronLeft size={16} />
      </IconButton>
      <IconButton
        label={s.playing ? 'Pause' : 'Play'}
        disabled={s.count < 2}
        onClick={s.toggle}
      >
        {s.playing ? <Pause size={15} /> : <Play size={15} />}
      </IconButton>
      <IconButton
        label="Next"
        disabled={s.index >= s.count - 1}
        onClick={() => s.go(s.index + 1)}
      >
        <ChevronRight size={16} />
      </IconButton>
      <IconButton
        label="Last"
        disabled={s.index >= s.count - 1}
        onClick={() => s.go(s.count - 1)}
      >
        <ChevronLast size={16} />
      </IconButton>
      <input
        type="range"
        min={0}
        max={Math.max(0, s.count - 1)}
        value={s.index}
        aria-label={`${noun} position`}
        onChange={(e) => s.go(Number(e.target.value))}
      />
      <span className="mono small">
        {noun} {s.count ? s.index + 1 : 0} of {s.count}
      </span>
      {extra}
    </div>
  );
}
