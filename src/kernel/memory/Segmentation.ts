export interface Segment {
  name: string;
  base: number;
  limit: number;
  /** Subset of "rwx". */
  access: string;
}

export type SegmentResult = {
  ok: boolean;
  physical: number | null;
  explanation: string;
  fault: null | 'no-segment' | 'limit' | 'protection';
};

/** Logical address (segment, offset) → base + offset, after bounds and permission checks. */
export function translateSegment(
  table: readonly Segment[],
  segment: number,
  offset: number,
  want: 'r' | 'w' | 'x' = 'r',
): SegmentResult {
  if (!Number.isInteger(offset) || offset < 0) throw new Error('The offset must be a non-negative integer');
  const s = table[segment];
  if (!s)
    return {
      ok: false,
      physical: null,
      fault: 'no-segment',
      explanation: `Segment ${segment} does not exist: trap.`,
    };
  if (offset >= s.limit)
    return {
      ok: false,
      physical: null,
      fault: 'limit',
      explanation: `Offset ${offset} ≥ limit ${s.limit} of the ${s.name} segment: trap, addressing error. The last legal offset is ${s.limit - 1}.`,
    };
  if (!s.access.includes(want))
    return {
      ok: false,
      physical: null,
      fault: 'protection',
      explanation: `The ${s.name} segment allows "${s.access}", not "${want}": protection fault.`,
    };
  return {
    ok: true,
    physical: s.base + offset,
    fault: null,
    explanation: `Offset ${offset} < limit ${s.limit}, so physical = base ${s.base} + ${offset} = ${s.base + offset}.`,
  };
}

/** Pairs of segments that overlap in physical memory. */
export function overlappingSegments(table: readonly Segment[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < table.length; i++)
    for (let j = i + 1; j < table.length; j++)
      if (table[i].base < table[j].base + table[j].limit && table[j].base < table[i].base + table[i].limit)
        out.push([i, j]);
  return out;
}

/** What paging and segmentation each waste for the same process image. */
export function compareWithPaging(table: readonly Segment[], pageSize: number) {
  const bytes = table.reduce((a, s) => a + s.limit, 0);
  const pages = table.reduce((a, s) => a + Math.ceil(s.limit / pageSize), 0);
  return {
    bytes,
    segments: table.length,
    pages,
    pagingInternal: pages * pageSize - bytes,
    pagingEntries: pages,
    segmentEntries: table.length,
  };
}
