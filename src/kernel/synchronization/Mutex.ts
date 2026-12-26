// Used by the live kernel and the sync lab. Release hands the lock directly to
// the longest waiter, so nobody can sneak in between.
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
  // not recursive
  return m.owner === id ? 'self-deadlock' : 'blocked';
}

// returns the thread to wake up
export function mutexRelease(m: MutexState, id: number): number | null {
  if (m.owner !== id)
    throw new Error(
      `thread ${id} released mutex "${m.name}" owned by ${m.owner ?? 'nobody'}`,
    );
  const next = m.waiters.shift() ?? null;
  m.owner = next;
  if (next !== null) m.acquisitions++;
  return next;
}
