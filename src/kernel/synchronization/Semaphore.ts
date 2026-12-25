/**
 * Counting semaphore with a non-negative value and an explicit FIFO wait list.
 *
 *   wait   (P): if value > 0, decrement and continue; otherwise block.
 *   signal (V): if somebody waits, hand the permit straight to them (value stays 0); otherwise increment.
 *
 * Some textbooks let the value go negative to encode the queue length; `waiters.length` is that number.
 */
export interface SemaphoreState {
  name: string;
  value: number;
  waiters: number[];
}

export const createSemaphore = (name: string, value: number): SemaphoreState => {
  if (!Number.isInteger(value) || value < 0) throw new Error('A semaphore starts at a non-negative integer');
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

/** Returns the thread to wake, or null when the permit was banked. */
export function semSignal(s: SemaphoreState): number | null {
  const next = s.waiters.shift();
  if (next !== undefined) return next;
  s.value++;
  return null;
}
