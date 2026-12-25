import type { ReplacementId } from '../core/SystemConfig';
import { createRng } from '../core/RandomGenerator';
import { chooseVictim, type FrameMeta } from './ReplacementPolicy';

export interface Reference {
  page: number;
  write?: boolean;
}

export interface ReplacementStep {
  index: number;
  page: number;
  write: boolean;
  hit: boolean;
  /** Page held by each frame after this reference; null when empty. */
  frames: (number | null)[];
  dirty: boolean[];
  referenced: boolean[];
  frame: number;
  victim: number | null;
  writeBack: boolean;
  hits: number;
  faults: number;
  hand: number;
  explanation: string;
  scores: { frame: number; page: number; score: number | null; note?: string }[];
}

export interface ReplacementResult {
  policy: ReplacementId;
  frameCount: number;
  steps: ReplacementStep[];
  references: number;
  hits: number;
  faults: number;
  hitRatio: number;
  faultRatio: number;
  dirtyEvictions: number;
  /** references * memory time + faults * fault service + dirty evictions * write-back. */
  accessCostNs: number;
}

export interface CostModel {
  memoryNs: number;
  faultNs: number;
  writeBackNs: number;
}
export const DEFAULT_COSTS: CostModel = { memoryNs: 100, faultNs: 8_000_000, writeBackNs: 8_000_000 };

/**
 * Run one reference string through one policy, in isolation from the rest of the kernel.
 * Frames start empty and are filled in index order; every first reference is a (compulsory) fault.
 */
export function simulateReplacement(
  refs: Reference[],
  frameCount: number,
  policy: ReplacementId,
  opts: { seed?: number; costs?: CostModel } = {},
): ReplacementResult {
  if (!Number.isInteger(frameCount) || frameCount < 1) throw new Error('At least one frame is required');
  const costs = opts.costs ?? DEFAULT_COSTS;
  const rng = createRng(opts.seed ?? 1);
  const meta: (FrameMeta & { page: number | null; dirty: boolean })[] = Array.from(
    { length: frameCount },
    (_, id) => ({
      id,
      loadedAt: 0,
      lastUsed: 0,
      referenced: false,
      frequency: 0,
      page: null,
      dirty: false,
    }),
  );
  let clock = 0;
  const tick = () => ++clock;
  let hand = 0;
  let hits = 0;
  let faults = 0;
  let dirtyEvictions = 0;
  const steps: ReplacementStep[] = [];

  refs.forEach(({ page, write = false }, index) => {
    let f = meta.find((m) => m.page === page);
    const hit = f !== undefined;
    let victim: number | null = null;
    let writeBack = false;
    let explanation: string;
    let scores: ReplacementStep['scores'] = [];

    if (f) {
      hits++;
      explanation = `Page ${page} is already in frame ${f.id}: a hit.`;
    } else {
      faults++;
      f = meta.find((m) => m.page === null);
      if (f) {
        explanation = `Page ${page} is not resident. Frame ${f.id} is empty, so it is loaded there with no eviction.`;
      } else {
        const nextUse = (id: number) => {
          const p = meta[id].page;
          for (let i = index + 1; i < refs.length; i++) if (refs[i].page === p) return i;
          return Infinity;
        };
        const pageOf = meta.map((m) => m.page!);
        const choice = chooseVictim(policy, meta, { hand, frameCount, rng, tick, nextUse });
        hand = choice.hand;
        f = meta[choice.frame];
        victim = f.page!;
        writeBack = f.dirty;
        if (writeBack) dirtyEvictions++;
        scores = choice.scores.map((s) => ({ ...s, page: pageOf[s.frame] }));
        explanation =
          `Page ${page} is not resident and all frames are full. Page ${victim} (frame ${f.id}) is evicted because ${choice.reason}.` +
          (writeBack ? ' It is dirty, so it must be written back first.' : '');
      }
      f.page = page;
      f.dirty = false;
      f.loadedAt = tick();
      f.frequency = 0;
    }
    f.lastUsed = tick();
    f.referenced = true;
    f.frequency++;
    if (write) f.dirty = true;
    steps.push({
      index,
      page,
      write,
      hit,
      frames: meta.map((m) => m.page),
      dirty: meta.map((m) => m.dirty),
      referenced: meta.map((m) => m.referenced),
      frame: f.id,
      victim,
      writeBack,
      hits,
      faults,
      hand,
      explanation,
      scores,
    });
  });

  const n = refs.length;
  return {
    policy,
    frameCount,
    steps,
    references: n,
    hits,
    faults,
    hitRatio: n ? hits / n : 0,
    faultRatio: n ? faults / n : 0,
    dirtyEvictions,
    accessCostNs: n * costs.memoryNs + faults * costs.faultNs + dirtyEvictions * costs.writeBackNs,
  };
}

/** Parse "7, 0, 1w, 2": a trailing w marks a write reference. */
export function parseReferenceString(text: string): Reference[] {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0) throw new Error('Enter at least one page number');
  if (parts.length > 500) throw new Error('At most 500 references');
  return parts.map((p) => {
    const m = /^(\d{1,6})(w)?$/i.exec(p);
    if (!m) throw new Error(`"${p}" is not a page number (use digits, optionally followed by w for a write)`);
    return { page: Number(m[1]), write: Boolean(m[2]) };
  });
}

/** Frame counts at which adding one frame increases FIFO faults: Belady's anomaly. */
export function findBelady(refs: Reference[], maxFrames: number, policy: ReplacementId = 'fifo') {
  const curve = Array.from({ length: maxFrames }, (_, i) => ({
    frames: i + 1,
    faults: simulateReplacement(refs, i + 1, policy).faults,
  }));
  const anomalies = curve.filter((c, i) => i > 0 && c.faults > curve[i - 1].faults).map((c) => c.frames);
  return { curve, anomalies };
}

/** Denning working set sizes: distinct pages among the last `window` references. */
export function workingSetSizes(refs: Reference[], window: number): number[] {
  return refs.map((_, i) => new Set(refs.slice(Math.max(0, i - window + 1), i + 1).map((r) => r.page)).size);
}
