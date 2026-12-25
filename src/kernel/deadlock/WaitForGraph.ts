/**
 * Find a cycle in a wait-for graph with depth-first search, or null. With `start` given, only cycles
 * reachable from it are considered. A cycle proves deadlock only when every resource involved has a
 * single instance; use Detection.ts otherwise.
 */
export function findWaitCycle<T>(edges: readonly { from: T; to: T }[], start?: T): T[] | null {
  const out = new Map<T, T[]>();
  for (const e of edges) {
    if (!out.has(e.from)) out.set(e.from, []);
    out.get(e.from)!.push(e.to);
  }
  const done = new Set<T>();
  const path: T[] = [];
  const onPath = new Set<T>();
  const visit = (n: T): T[] | null => {
    if (onPath.has(n)) return path.slice(path.indexOf(n));
    if (done.has(n)) return null;
    path.push(n);
    onPath.add(n);
    for (const m of out.get(n) ?? []) {
      const c = visit(m);
      if (c) return c;
    }
    path.pop();
    onPath.delete(n);
    done.add(n);
    return null;
  };
  for (const n of start === undefined ? out.keys() : [start]) {
    const c = visit(n);
    if (c) return c;
  }
  return null;
}
