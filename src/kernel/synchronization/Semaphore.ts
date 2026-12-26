// The value never goes negative (some textbooks do that to count the waiters).
// signal hands the permit straight to a waiter if there is one.
export interface SemaphoreState {
  name: string;
  value: number;
  waiters: number[];
}

export const createSemaphore = (
  name: string,
  value: number,
): SemaphoreState => {
  if (!Number.isInteger(value) || value < 0)
    throw new Error('A semaphore starts at a non-negative integer');
  return { name, value, waiters: [] };
};

export function semWait(s: SemaphoreState, id: number): 'acquired' | 'blocked' {
  if (s.value > 0) {
    s.value--;
    return 'acquired';
  }
  s.waiters.push(id);
  return 'blocked';
}

// returns the thread to wake up, null if nobody waits
export function semSignal(s: SemaphoreState): number | null {
  const next = s.waiters.shift();
  if (next !== undefined) return next;
  s.value++;
  return null;
}
