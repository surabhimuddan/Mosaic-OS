export { plural } from '../kernel/core/text';
export const num = (x: number | null | undefined, digits = 2): string =>
  x === null || x === undefined
    ? '–'
    : Number.isInteger(x)
      ? String(x)
      : x.toFixed(digits);
export const pct = (x: number | null | undefined, digits = 1): string =>
  x === null || x === undefined ? '–' : `${(x * 100).toFixed(digits)}%`;

export const hue = (index: number): string =>
  `var(--c${(((index % 8) + 8) % 8) + 1})`;

// same colour for a process everywhere, init is grey
export const procColor = (pid: number | null | undefined): string =>
  pid === null || pid === undefined || pid <= 1 ? 'var(--c0)' : hue(pid - 2);

export function download(name: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// so half of it is a readable number too
export function niceTop(max: number, whole: boolean): number {
  const half = Math.max(max, whole ? 2 : 1e-9) / 2;
  const unit = 10 ** Math.floor(Math.log10(half));
  const step =
    [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]
      .map((m) => m * unit)
      .find((m) => m >= half - 1e-9 && (!whole || Number.isInteger(m))) ??
    10 * unit;
  return step * 2;
}
