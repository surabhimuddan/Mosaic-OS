import { create } from 'zustand';
import { listProgress, putProgress } from '../storage/db';
import type { Progress } from '../storage/schemas';

/** Completed labs, challenges and exam statistics, by id such as `lab:05` or `exam:cpu`. */
export const useProgress = create<Record<string, Progress>>(() => ({}));

export async function loadProgress(): Promise<void> {
  const all = await listProgress();
  useProgress.setState(Object.fromEntries(all.map((p) => [p.id, p])), true);
}

export function record(id: string, change: { done?: boolean; correct?: boolean }): void {
  const old = useProgress.getState()[id] ?? { id, done: false, attempts: 0, correct: 0, at: 0 };
  const next: Progress = {
    id,
    done: change.done ?? old.done,
    attempts: old.attempts + (change.correct === undefined ? 0 : 1),
    correct: old.correct + (change.correct ? 1 : 0),
    at: Date.now(),
  };
  useProgress.setState({ [id]: next });
  void putProgress(next);
}
