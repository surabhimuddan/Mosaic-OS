import type { LogEvent, LogType } from '../../kernel/core/EventTypes';

/** Bookkeeping that would drown the plot. The Kernel Inspector shows everything. */
const QUIET: ReadonlySet<LogType> = new Set<LogType>([
  'TLB_HIT',
  'TLB_MISS',
  'PAGE_REQUESTED',
  'CPU_BURST_COMPLETE',
  'CONTEXT_SWITCH_COMPLETED',
  'INTERRUPT_RAISED',
  'TIME_QUANTUM_EXPIRED',
]);

/**
 * The chain of events behind a process's latest activity: from the user action (or its creation) that
 * started it to now. These are the kernel's own log entries, in order, and nothing else.
 */
export function storyFor(log: LogEvent[], pid: number, limit = 80): LogEvent[] {
  let start = -1;
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (
      e.pid === pid &&
      (e.type === 'PROCESS_CREATED' || (e.type === 'INTERRUPT_HANDLED' && e.resource === 'keyboard'))
    ) {
      start = i;
      break;
    }
  }
  if (start < 0)
    start = Math.max(
      0,
      log.findIndex((e) => e.pid === pid),
    );
  return log
    .slice(start)
    .filter((e) => e.pid === pid && !QUIET.has(e.type))
    .slice(0, limit);
}
