import { plural } from '../core/text';
import type { ReplacementId } from '../core/SystemConfig';
import { nextFloat, type RngState } from '../core/RandomGenerator';

export interface FrameMeta {
  id: number;
  // a counter instead of time, so there are no ties
  loadedAt: number;
  lastUsed: number;
  referenced: boolean;
  frequency: number;
}

export interface VictimContext {
  hand: number;
  frameCount: number;
  rng: RngState;
  tick: () => number;
  // only for optimal, Infinity = never used again
  nextUse?: (frameId: number) => number;
}

export interface VictimChoice {
  frame: number;
  hand: number;
  reason: string;
  // what each frame was compared on, for explain()
  scores: { frame: number; score: number | null; note?: string }[];
}

const minBy = (xs: FrameMeta[], key: (f: FrameMeta) => number) =>
  xs.reduce((best, f) => (key(f) < key(best) ? f : best));

// clears reference bits for clock and second chance, as those algorithms do
export function chooseVictim(
  policy: ReplacementId,
  candidates: FrameMeta[],
  ctx: VictimContext,
): VictimChoice {
  if (candidates.length === 0)
    throw new Error('chooseVictim needs at least one candidate');
  const scored = (key: (f: FrameMeta) => number | null) =>
    candidates.map((f) => ({ frame: f.id, score: key(f) }));

  switch (policy) {
    case 'fifo': {
      const v = minBy(candidates, (f) => f.loadedAt);
      return {
        frame: v.id,
        hand: ctx.hand,
        scores: scored((f) => f.loadedAt),
        reason: 'it was loaded earliest',
      };
    }
    case 'lru': {
      const v = minBy(candidates, (f) => f.lastUsed);
      return {
        frame: v.id,
        hand: ctx.hand,
        scores: scored((f) => f.lastUsed),
        reason: 'it was used least recently',
      };
    }
    case 'lfu': {
      const least = Math.min(...candidates.map((f) => f.frequency));
      const tied = candidates.filter((f) => f.frequency === least);
      const v = minBy(tied, (f) => f.lastUsed);
      const reason =
        tied.length > 1
          ? `it ties for the fewest references (${least}) and was used least recently among those`
          : `it has the fewest references (${least})`;
      return {
        frame: v.id,
        hand: ctx.hand,
        scores: scored((f) => f.frequency),
        reason,
      };
    }
    case 'random': {
      const v = candidates[Math.floor(nextFloat(ctx.rng) * candidates.length)];
      return {
        frame: v.id,
        hand: ctx.hand,
        scores: scored(() => null),
        reason: 'the seeded generator selected it',
      };
    }
    case 'optimal': {
      if (!ctx.nextUse)
        throw new Error(
          'Optimal replacement requires the future reference string',
        );
      const use = ctx.nextUse;
      const far = Math.max(...candidates.map((f) => use(f.id)));
      const v = minBy(
        candidates.filter((f) => use(f.id) === far),
        (f) => f.loadedAt,
      );
      return {
        frame: v.id,
        hand: ctx.hand,
        scores: candidates.map((f) => {
          const u = use(f.id);
          return Number.isFinite(u)
            ? { frame: f.id, score: u }
            : { frame: f.id, score: null, note: 'never used again' };
        }),
        reason: Number.isFinite(far)
          ? 'its next use is furthest in the future'
          : 'it is never used again',
      };
    }
    case 'second-chance': {
      // a referenced page goes to the back of the queue with its bit cleared
      const spared: number[] = [];
      for (;;) {
        const head = minBy(candidates, (f) => f.loadedAt);
        if (!head.referenced) {
          return {
            frame: head.id,
            hand: ctx.hand,
            scores: scored((f) => f.loadedAt),
            reason: spared.length
              ? `${plural(spared.length, 'older page')} got a second chance because the reference bit was set; this was the first with a clear bit`
              : 'it is the oldest page and its reference bit is clear',
          };
        }
        head.referenced = false;
        head.loadedAt = ctx.tick();
        spared.push(head.id);
      }
    }
    case 'clock': {
      const byId = new Map(candidates.map((f) => [f.id, f]));
      let hand = ctx.hand % ctx.frameCount;
      let cleared = 0;
      for (;;) {
        const f = byId.get(hand);
        const next = (hand + 1) % ctx.frameCount;
        if (f) {
          if (!f.referenced) {
            return {
              frame: f.id,
              hand: next,
              scores: scored((x) => (x.referenced ? 1 : 0)),
              reason: `the hand cleared ${plural(cleared, 'reference bit')} before reaching this frame, whose bit was already 0`,
            };
          }
          f.referenced = false;
          cleared++;
        }
        hand = next;
      }
    }
  }
}
