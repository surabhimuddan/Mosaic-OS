import type { KernelState, Pid, Time } from '../core/types';
import { processState } from '../process/ProcessManager';
import type { ProcessState } from '../core/types';

/**
 * Definitions (all times in virtual ms):
 *   turnaround = completion - arrival
 *   response   = first dispatch - arrival
 *   waiting    = time actually spent in the ready queue (never includes I/O, sleep or suspension)
 * so for every finished single-threaded process
 *   turnaround = cpu + waiting + blocked + suspended.
 * Averages cover finished processes only (response covers started ones). For a multithreaded process,
 * waiting, blocked and cpu are sums over its threads.
 */
export interface ProcessMetrics {
  pid: Pid;
  name: string;
  state: ProcessState;
  arrival: Time;
  completion: Time | null;
  burst: Time;
  cpu: Time;
  waiting: Time;
  blocked: Time;
  suspended: Time;
  maxReadyStretch: Time;
  turnaround: Time | null;
  response: Time | null;
  contextSwitches: number;
  preemptions: number;
  pageFaults: number;
  priority: number;
}

export interface SystemMetrics {
  /** End of the measured window: the last completion for a finished run, otherwise now. */
  elapsed: Time;
  completed: number;
  unfinished: number;
  avgWaiting: number | null;
  avgTurnaround: number | null;
  avgResponse: number | null;
  maxWaiting: number | null;
  /** Finished processes per virtual ms. */
  throughput: number;
  /** Shares of total core time (elapsed * cores): busy + switching + idle = 1. */
  utilization: number;
  overhead: number;
  idleShare: number;
  busy: Time;
  switching: Time;
  idle: Time;
  contextSwitches: number;
  /** Worst waiting time divided by mean waiting time; large values hint at starvation. */
  starvationIndex: number | null;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function processMetrics(s: KernelState): ProcessMetrics[] {
  return [...s.processes.values()].map((p) => {
    const m: ProcessMetrics = {
      pid: p.pid,
      name: p.name,
      state: processState(p, s.threads),
      arrival: p.arrival,
      completion: p.completedAt,
      burst: p.burstTotal,
      cpu: 0,
      waiting: 0,
      blocked: 0,
      suspended: 0,
      maxReadyStretch: 0,
      turnaround: p.completedAt === null ? null : p.completedAt - p.arrival,
      response: null,
      contextSwitches: 0,
      preemptions: 0,
      pageFaults: p.pageFaults,
      priority: p.priority,
    };
    for (const tid of p.threads) {
      const t = s.threads.get(tid)!;
      // Include the interval still open, without modifying the state.
      const open = s.now - t.stateSince;
      const cpu = t.state === 'RUNNING' ? s.cpus.find((c) => c.tid === tid) : undefined;
      m.cpu += t.cpuTime + (cpu ? s.now - cpu.since : 0);
      m.waiting += t.readyTime + (t.state === 'READY' ? open : 0);
      m.blocked += t.blockedTime + (t.state === 'WAITING' ? open : 0);
      m.suspended += t.suspendedTime + (t.state.startsWith('SUSPENDED') ? open : 0);
      m.maxReadyStretch = Math.max(m.maxReadyStretch, t.maxReadyStretch, t.state === 'READY' ? open : 0);
      m.contextSwitches += t.contextSwitches;
      m.preemptions += t.preemptions;
      if (t.firstRun !== null) {
        const r = t.firstRun - p.arrival;
        m.response = m.response === null ? r : Math.min(m.response, r);
      }
    }
    return m;
  });
}

export function systemMetrics(s: KernelState, procs = processMetrics(s)): SystemMetrics {
  const done = procs.filter((p) => p.turnaround !== null);
  const active = procs.some((p) => p.completion === null);
  const elapsed = active || !done.length ? s.now : Math.max(...done.map((p) => p.completion!));
  let busy = 0;
  let switching = 0;
  for (const c of s.cpus) {
    const open = s.now - c.since;
    busy += c.busy + (c.phase === 'run' ? open : 0);
    switching += c.switching + (c.phase === 'switch' ? open : 0);
  }
  const total = elapsed * s.cpus.length;
  const idle = Math.max(0, total - busy - switching);
  const share = (x: number) => (total ? x / total : 0);
  const avgWaiting = mean(done.map((p) => p.waiting));
  const maxWaiting = done.length ? Math.max(...done.map((p) => p.waiting)) : null;
  return {
    elapsed,
    completed: done.length,
    unfinished: procs.length - done.length,
    avgWaiting,
    avgTurnaround: mean(done.map((p) => p.turnaround!)),
    avgResponse: mean(procs.filter((p) => p.response !== null).map((p) => p.response!)),
    maxWaiting,
    throughput: elapsed ? done.length / elapsed : 0,
    utilization: share(busy),
    overhead: share(switching),
    idleShare: share(idle),
    busy,
    switching,
    idle,
    contextSwitches: s.counters.contextSwitches,
    starvationIndex: avgWaiting ? maxWaiting! / avgWaiting : null,
  };
}
