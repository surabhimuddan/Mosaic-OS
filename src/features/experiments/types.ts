/** One measurement: one algorithm on one workload with one seed. */
export interface Row {
  workload: string;
  /** The value of whatever this experiment sweeps, such as "4 frames". Empty when nothing is swept. */
  setting: string;
  algorithm: string;
  seed: number;
  metrics: Record<string, number>;
}

export interface Summary {
  workload: string;
  setting: string;
  algorithm: string;
  runs: number;
  /** Mean over seeds, and the sample standard deviation. */
  mean: Record<string, number>;
  sd: Record<string, number>;
}

export interface Experiment {
  id: string;
  group: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  title: string;
  question: string;
  config: Record<string, unknown>;
  workload: string;
  /** How many seeds the full run uses; the smoke run uses two. */
  seeds: number;
  run: (seed: number) => Row[];
  /** Sentences computed from this run's own numbers, so they cannot disagree with the table. */
  observe: (find: Find) => string[];
  limitations: string;
}

/** Mean of one metric for one cell of the results. Throws when the cell does not exist. */
export type Find = (metric: string, algorithm: string, workload?: string, setting?: string) => number;

export function summarise(rows: Row[]): Summary[] {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = JSON.stringify([r.workload, r.setting, r.algorithm]);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map((g) => {
    const mean: Record<string, number> = {};
    const sd: Record<string, number> = {};
    for (const m of Object.keys(g[0].metrics)) {
      const xs = g.map((r) => r.metrics[m]);
      const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
      mean[m] = avg;
      sd[m] = xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - avg) ** 2, 0) / (xs.length - 1)) : 0;
    }
    const { workload, setting, algorithm } = g[0];
    return { workload, setting, algorithm, runs: g.length, mean, sd };
  });
}

export function finder(summaries: Summary[]): Find {
  return (metric, algorithm, workload = '', setting = '') => {
    const s = summaries.find(
      (x) =>
        x.algorithm === algorithm &&
        (!workload || x.workload === workload) &&
        (!setting || x.setting === setting),
    );
    if (!s || !(metric in s.mean))
      throw new Error(`no result for ${metric} / ${algorithm} / ${workload} / ${setting}`);
    return s.mean[metric];
  };
}
