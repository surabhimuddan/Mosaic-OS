/**
 * Engine benchmarks: `npm run benchmark`. Unlike the experiments these measure real time on this
 * computer, so the numbers differ between machines and runs. Writes benchmarks/results.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { Kernel } from '../src/kernel/core/Kernel';
import { createRng } from '../src/kernel/core/RandomGenerator';
import type { SystemConfig } from '../src/kernel/core/SystemConfig';
import { makeProgram } from '../src/kernel/core/Workloads';
import { cloneState, Session } from '../src/kernel/debugging/Session';
import { buildView } from '../src/kernel/debugging/View';
import { simulateReplacement } from '../src/kernel/memory/PageReplacement';
import { Recorder } from '../src/kernel/metrics/Timeline';
import { explore } from '../src/kernel/synchronization/ConcurrencyVM';
import { diningProblem } from '../src/kernel/synchronization/Problems';

const WORKLOAD: Partial<SystemConfig> = { seed: 7, frames: 48, contextSwitchCost: 1, quantum: 4 };

function load(
  dispatch: (spec: { name: string; pages: number; program: ReturnType<typeof makeProgram> }) => void,
  n: number,
  burst: number,
): void {
  const r = createRng(7);
  for (let i = 0; i < n; i++)
    dispatch({
      name: `job${i}`,
      pages: 8,
      program: makeProgram(r, { burst, pages: 8, pageSize: 1024, ioEvery: 15, disk: i % 2 === 0 }),
    });
}

/** Median of several timed runs, after one warm-up. `prepare` is not timed. */
function time<T>(prepare: () => T, run: (x: T) => number, runs = 5): { ms: number; units: number } {
  run(prepare());
  const ms: number[] = [];
  let units = 0;
  for (let i = 0; i < runs; i++) {
    const x = prepare();
    const t = performance.now();
    units = run(x);
    ms.push(performance.now() - t);
  }
  return { ms: ms.sort((a, b) => a - b)[Math.floor(runs / 2)], units };
}

const results: Record<string, unknown> = {};
const say = (name: string, value: string) => console.log(`${name.padEnd(46)} ${value}`);
const int = (x: number) => Math.round(x).toLocaleString('en');

for (const trace of ['off', 'essential', 'full'] as const) {
  const { ms, units } = time(
    () => {
      const k = new Kernel({ ...WORKLOAD, trace }, new Recorder());
      load((spec) => k.dispatch({ type: 'spawn', spec }), 40, 1500);
      return k;
    },
    (k) => k.run(),
  );
  results[`engine, trace ${trace}`] = { events: units, ms, eventsPerSecond: (1000 * units) / ms };
  say(
    `Engine, trace ${trace}`,
    `${int((1000 * units) / ms)} events/s (${int(units)} events in ${ms.toFixed(1)} ms)`,
  );
}

{
  const make = () => {
    const s = new Session(WORKLOAD);
    load((spec) => s.dispatch({ type: 'spawn', spec }), 40, 1500);
    return s;
  };
  const { ms, units } = time(make, (s) => s.run());
  const s = make();
  s.run();
  const bytes = JSON.stringify(s.kernel.s, (k, v: unknown) =>
    k === 'program' ? undefined : v instanceof Map ? [...v] : v,
  ).length;
  const snap = time(
    () => s,
    (x) => (cloneState(x.kernel.s), 1),
    25,
  );
  const view = time(
    () => s,
    (x) => (structuredClone(buildView(x.kernel)), 1),
    25,
  );
  const seek = time(
    () => s,
    (x) => (x.stateAt(Math.floor(x.step * 0.63)), 1),
    7,
  );
  results['session with snapshots'] = {
    events: units,
    ms,
    eventsPerSecond: (1000 * units) / ms,
    snapshots: s.snapshotCount,
    snapshotMs: snap.ms,
    stateJsonBytes: bytes,
    viewMs: view.ms,
    seekMs: seek.ms,
  };
  say(
    'Session (journal + snapshots), full trace',
    `${int((1000 * units) / ms)} events/s, ${s.snapshotCount} snapshots kept`,
  );
  say('One snapshot', `${snap.ms.toFixed(2)} ms, about ${int(bytes / 1024)} KB as JSON`);
  say('One interface update (view built and cloned)', `${view.ms.toFixed(2)} ms`);
  say('Time travel to a moment 63% back', `${seek.ms.toFixed(1)} ms`);
}

{
  const refs = Array.from({ length: 20_000 }, (_, i) => ({ page: (i * i) % 97 }));
  const { ms } = time(
    () => refs,
    (r) => simulateReplacement(r, 16, 'lru').faults,
    3,
  );
  results['page replacement, 20000 references'] = { ms };
  say('LRU over 20,000 references, all steps kept', `${ms.toFixed(1)} ms`);
}
{
  const { ms, units } = time(
    () => diningProblem(4, 1, 'naive'),
    (p) => explore(p, 60_000).states,
    3,
  );
  results['interleaving search'] = { states: units, ms };
  say('All interleavings of four philosophers', `${int(units)} states in ${ms.toFixed(0)} ms`);
}
{
  // Bounded history: memory must level off however long the machine runs.
  setFlagsFromString('--expose_gc');
  const gc = runInNewContext('gc') as () => void;
  const k = new Kernel({ ...WORKLOAD, trace: 'full' }, new Recorder());
  load((spec) => k.dispatch({ type: 'spawn', spec }), 40, 4000);
  const heap = () => (gc(), process.memoryUsage().heapUsed / 1048576);
  let events = 0;
  const runTo = (n: number) => {
    while (k.queue.hasForegroundWork() && events < n && k.step()) events++;
  };
  runTo(50_000); // the history buffers are full by now
  const before = heap();
  runTo(200_000);
  const after = heap();
  results['heap growth'] = {
    events,
    mb: after - before,
    exact: Boolean(gc),
    logKept: k.rec.log.items.length,
    logDropped: k.rec.log.dropped,
  };
  say(
    'Heap change from event 50,000 to 200,000',
    `${(after - before).toFixed(1)} MB (${int(k.rec.log.items.length)} log entries kept, ${int(k.rec.log.dropped)} dropped)`,
  );
}

const out = join(dirname(fileURLToPath(import.meta.url)), 'results.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  `${JSON.stringify({ node: process.version, cpu: cpus()[0]?.model, platform: process.platform, results }, null, 2)}\n`,
);
console.log('\nWrote benchmarks/results.json');
