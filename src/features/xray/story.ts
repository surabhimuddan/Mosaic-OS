import type { LogEvent, LogType } from '../../kernel/core/EventTypes';

// too noisy for x-ray, the inspector shows them
const QUIET: ReadonlySet<LogType> = new Set<LogType>([
  'TLB_HIT',
  'TLB_MISS',
  'PAGE_REQUESTED',
  'CPU_BURST_COMPLETE',
  'CONTEXT_SWITCH_COMPLETED',
  'INTERRUPT_RAISED',
  'TIME_QUANTUM_EXPIRED',
]);

// events of a process since its last user input, or since it was created
export function storyFor(log: LogEvent[], pid: number, limit = 80): LogEvent[] {
  let start = -1;
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (
      e.pid === pid &&
      (e.type === 'PROCESS_CREATED' ||
        (e.type === 'INTERRUPT_HANDLED' && e.resource === 'keyboard'))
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
