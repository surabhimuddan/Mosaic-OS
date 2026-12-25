/**
 * Mutex as plain data plus pure transitions. The live kernel and the concurrency laboratory both use
 * these functions, so a lock means the same thing everywhere.
 *
 * Semantics: FIFO hand-off. Releasing a contended mutex passes ownership directly to the longest
 * waiter, so no third thread can barge in between.
 */
export interface MutexState {
  name: string;
  owner: number | null;
  waiters: number[];
  acquisitions: number;
  contentions: number;
}

export const createMutex = (name: string): MutexState => ({
  name,
  owner: null,
  waiters: [],
  acquisitions: 0,
  contentions: 0,
});

export type AcquireResult = 'acquired' | 'blocked' | 'self-deadlock';

export function mutexAcquire(m: MutexState, id: number): AcquireResult {
  if (m.owner === null) {
    m.owner = id;
    m.acquisitions++;
    return 'acquired';
  }
  m.contentions++;
  if (!m.waiters.includes(id)) m.waiters.push(id);
  // Non-recursive: the owner waiting for itself can never proceed.
  return m.owner === id ? 'self-deadlock' : 'blocked';
}

/** Returns the new owner that must be woken, or null. Releasing a mutex you do not own is an error. */
export function mutexRelease(m: MutexState, id: number): number | null {
  if (m.owner !== id)
    throw new Error(`thread ${id} released mutex "${m.name}" owned by ${m.owner ?? 'nobody'}`);
  const next = m.waiters.shift() ?? null;
  m.owner = next;
  if (next !== null) m.acquisitions++;
  return next;
}
