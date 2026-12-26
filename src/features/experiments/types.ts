export interface Row {
  workload: string;
  // what is being varied, e.g. "4 frames"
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
  // for the full run, the smoke run uses 2
  seeds: number;
  run: (seed: number) => Row[];
  // built from the numbers, so the text can't disagree with the table
  observe: (find: Find) => string[];
  limitations: string;
}

// throws if the cell doesn't exist
export type Find = (
  metric: string,
  algorithm: string,
  workload?: string,
  setting?: string,
) => number;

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
      sd[m] =
        xs.length > 1
          ? Math.sqrt(
              xs.reduce((a, x) => a + (x - avg) ** 2, 0) / (xs.length - 1),
            )
          : 0;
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
      throw new Error(
        `no result for ${metric} / ${algorithm} / ${workload} / ${setting}`,
      );
    return s.mean[metric];
  };
}
