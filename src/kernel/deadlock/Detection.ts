import { plural } from '../core/text';
import type { Matrix } from './BankersAlgorithm';

export interface DetectionInput {
  available: number[];
  allocation: Matrix;
  /** Outstanding requests, not maximum claims: detection looks at the present, avoidance at the future. */
  request: Matrix;
}

export interface DetectionStep {
  process: number;
  reason: string;
  workAfter: number[];
}

/**
 * Deadlock detection for resources with any number of instances. A process holding nothing starts
 * finished, because it cannot be part of a deadlock.
 */
export function detectDeadlock(d: DetectionInput): {
  deadlocked: number[];
  steps: DetectionStep[];
  order: number[];
} {
  const m = d.available.length;
  if (d.allocation.length !== d.request.length)
    throw new Error('Allocation and Request need the same number of rows');
  for (const r of [d.available, ...d.allocation, ...d.request])
    if (r.length !== m || r.some((x) => !Number.isInteger(x) || x < 0))
      throw new Error(`Every row needs ${m} non-negative integers`);
  const finish = d.allocation.map((row) => row.every((x) => x === 0));
  let work = [...d.available];
  const steps: DetectionStep[] = finish.flatMap((f, i) =>
    f ? [{ process: i, reason: 'holds nothing', workAfter: work }] : [],
  );
  for (;;) {
    const i = d.request.findIndex((r, p) => !finish[p] && r.every((x, j) => x <= work[j]));
    if (i < 0) break;
    work = work.map((x, j) => x + d.allocation[i][j]);
    finish[i] = true;
    steps.push({
      process: i,
      reason: 'its request can be met; it finishes and releases everything',
      workAfter: work,
    });
  }
  return { deadlocked: finish.flatMap((f, i) => (f ? [] : [i])), steps, order: steps.map((s) => s.process) };
}

export interface RagEdge {
  kind: 'assignment' | 'request';
  process: number;
  resource: number;
}

/** A resource allocation graph with instance counts. */
export interface ResourceGraph {
  processes: number;
  instances: number[];
  edges: RagEdge[];
}

export function validateGraph(g: ResourceGraph): void {
  g.instances.forEach((n, r) => {
    const used = g.edges.filter((e) => e.kind === 'assignment' && e.resource === r).length;
    if (used > n) throw new Error(`R${r} has ${plural(n, 'instance')} but ${used} are assigned`);
    // Such a request can never be met, whatever the others do, so it would be an error and not a deadlock.
    for (let p = 0; p < g.processes; p++) {
      const asked = g.edges.filter((e) => e.kind === 'request' && e.resource === r && e.process === p).length;
      if (asked > n)
        throw new Error(`R${r} has only ${plural(n, 'instance')}, so P${p} cannot request ${asked}`);
    }
  });
}

export function graphToMatrices(g: ResourceGraph): DetectionInput {
  validateGraph(g);
  const count = (kind: RagEdge['kind']) =>
    Array.from({ length: g.processes }, (_, p) =>
      g.instances.map(
        (_, r) => g.edges.filter((e) => e.kind === kind && e.process === p && e.resource === r).length,
      ),
    );
  const allocation = count('assignment');
  return {
    allocation,
    request: count('request'),
    available: g.instances.map((n, r) => n - allocation.reduce((a, row) => a + row[r], 0)),
  };
}

/** Cycle in the bipartite graph: process → requested resource, resource → holder. Nodes are "P0", "R1". */
export function findGraphCycle(g: ResourceGraph): string[] | null {
  const next = (n: string): string[] =>
    n[0] === 'P'
      ? g.edges.filter((e) => e.kind === 'request' && `P${e.process}` === n).map((e) => `R${e.resource}`)
      : g.edges.filter((e) => e.kind === 'assignment' && `R${e.resource}` === n).map((e) => `P${e.process}`);
  const done = new Set<string>();
  const path: string[] = [];
  const visit = (n: string): string[] | null => {
    const at = path.indexOf(n);
    if (at >= 0) return path.slice(at);
    if (done.has(n)) return null;
    path.push(n);
    for (const m of next(n)) {
      const c = visit(m);
      if (c) return c;
    }
    path.pop();
    done.add(n);
    return null;
  };
  for (let p = 0; p < g.processes; p++) {
    const c = visit(`P${p}`);
    if (c) return c;
  }
  return null;
}

export interface GraphAnalysis {
  cycle: string[] | null;
  deadlocked: number[];
  verdict: string;
}

/** A cycle is necessary for deadlock, and sufficient only when its resources are single-instance. */
export function analyzeGraph(g: ResourceGraph): GraphAnalysis {
  const cycle = findGraphCycle(g);
  const { deadlocked } = detectDeadlock(graphToMatrices(g));
  const names = deadlocked.map((p) => `P${p}`).join(', ');
  let verdict: string;
  if (!cycle) verdict = 'No cycle, therefore no deadlock.';
  else if (deadlocked.length) verdict = `There is a cycle and ${names} can never proceed: deadlock.`;
  else
    verdict =
      'There is a cycle but no deadlock: a resource in it has another instance whose holder can finish and release it.';
  return { cycle, deadlocked, verdict };
}

/**
 * Recovery by terminating processes one at a time, cheapest first (fewest held instances), until the
 * detection algorithm reports no deadlock.
 */
export function recoverByTermination(d: DetectionInput): { victims: number[]; after: DetectionInput } {
  const cur: DetectionInput = {
    available: [...d.available],
    allocation: d.allocation.map((r) => [...r]),
    request: d.request.map((r) => [...r]),
  };
  const victims: number[] = [];
  for (;;) {
    const { deadlocked } = detectDeadlock(cur);
    if (!deadlocked.length) return { victims, after: cur };
    const held = (p: number) => cur.allocation[p].reduce((a, b) => a + b, 0);
    const v = deadlocked.reduce((a, b) => (held(b) < held(a) ? b : a));
    victims.push(v);
    cur.available = cur.available.map((x, j) => x + cur.allocation[v][j]);
    cur.allocation[v] = cur.allocation[v].map(() => 0);
    cur.request[v] = cur.request[v].map(() => 0);
  }
}
