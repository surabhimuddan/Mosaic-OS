/**
 * mulberry32 — a tiny seeded generator. The state is a single uint32, so it lives inside
 * KernelState and is captured by snapshots. Nothing in the kernel may call Math.random().
 */
export interface RngState {
  s: number;
}

export function createRng(seed: number): RngState {
  return { s: seed >>> 0 };
}

/** Uniform float in [0, 1). */
export function nextFloat(r: RngState): number {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Uniform integer in [lo, hi], inclusive. */
export function nextInt(r: RngState, lo: number, hi: number): number {
  return lo + Math.floor(nextFloat(r) * (hi - lo + 1));
}

export function pick<T>(r: RngState, xs: readonly T[]): T {
  return xs[Math.floor(nextFloat(r) * xs.length)];
}

export function shuffle<T>(r: RngState, xs: readonly T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(nextFloat(r) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
