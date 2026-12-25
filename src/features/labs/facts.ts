import { Session } from '../../kernel/debugging/Session';
import { buildView, type KernelView } from '../../kernel/debugging/View';
import type { LogEvent } from '../../kernel/core/EventTypes';
import { runCpuLab, type JobSpec } from '../../kernel/scheduling/CpuLab';
import type { SchedulerId } from '../../kernel/core/SystemConfig';
import { runVm } from '../../kernel/synchronization/ConcurrencyVM';
import { readersWritersProblem, type RwPolicy } from '../../kernel/synchronization/Problems';
import { scenarioById } from '../scenarios/scenarios';

/** Runs a scenario to its end, so that statements about it can be checked. */
export function finalView(id: string): KernelView & { log: LogEvent[] } {
  const sc = scenarioById(id);
  const s = new Session(sc.config);
  for (const c of sc.setup) s.dispatch(structuredClone(c));
  s.run(50_000);
  return { ...buildView(s.kernel), log: [...s.kernel.rec.log.items] };
}

export const TEXTBOOK_JOBS: JobSpec[] = [
  { name: 'P1', arrival: 0, bursts: [8], priority: 3 },
  { name: 'P2', arrival: 1, bursts: [4], priority: 1 },
  { name: 'P3', arrival: 2, bursts: [9], priority: 4 },
  { name: 'P4', arrival: 3, bursts: [5], priority: 2 },
];
export const avgWait = (scheduler: SchedulerId, quantum = 3): number =>
  runCpuLab(TEXTBOOK_JOBS, { scheduler, quantum }).system.avgWaiting ?? NaN;

/** Steps until the writer first gets in, with three readers and one instruction per turn. */
export function firstWrite(policy: RwPolicy): number {
  const p = readersWritersProblem({ readers: 3, writers: 1, rounds: 2, policy, accessSteps: 8 });
  return runVm(p, { kind: 'round-robin', quantum: 1 }, 5000).findIndex((s) =>
    s.last?.text.startsWith('WRITE'),
  );
}
