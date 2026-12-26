import type { SpawnSpec } from './Commands';
import { nextFloat, nextInt, pick, type RngState } from './RandomGenerator';
import type { Instr } from './types';

export interface ProgramOptions {
  // ms
  burst: number;
  pages: number;
  pageSize: number;
  // mean ms between memory references
  refEvery?: number;
  writeRatio?: number;
  // share of references inside the current three-page working set
  locality?: number;
  ioEvery?: number;
  ioMs?: number;
  // use the disk queue instead of the device without contention
  disk?: boolean;
}

// The working set drifts slowly, so replacement policies have something to work
// with.
export function makeProgram(r: RngState, o: ProgramOptions): Instr[] {
  const {
    burst,
    pages,
    pageSize,
    refEvery = 2,
    writeRatio = 0.3,
    locality = 0.85,
    ioEvery = 0,
    ioMs = 8,
    disk = false,
  } = o;
  const out: Instr[] = [];
  let left = burst;
  let sinceIo = 0;
  let base = 0;
  while (left > 0) {
    if (pages > 0) {
      if (nextFloat(r) < 0.12) base = nextInt(r, 0, Math.max(0, pages - 3));
      const page =
        nextFloat(r) < locality
          ? Math.min(pages - 1, base + nextInt(r, 0, 2))
          : nextInt(r, 0, pages - 1);
      out.push({
        op: 'MEM',
        addr: page * pageSize + nextInt(r, 0, pageSize - 1),
        write: nextFloat(r) < writeRatio,
      });
    }
    const ms = Math.min(left, nextInt(r, 1, Math.max(1, refEvery * 2 - 1)));
    out.push({ op: 'COMPUTE', ms });
    left -= ms;
    sinceIo += ms;
    if (ioEvery && sinceIo >= ioEvery && left > 0) {
      out.push(
        disk
          ? {
              op: 'DISK',
              cylinder: nextInt(r, 0, 119),
              write: nextFloat(r) < 0.3,
            }
          : { op: 'IO', ms: ioMs },
      );
      sinceIo = 0;
    }
  }
  return out;
}

export function fuzzProgram(
  r: RngState,
  pages: number,
  pageSize: number,
  length: number,
): Instr[] {
  const out: Instr[] = [];
  const held: string[] = [];
  for (let i = 0; i < length; i++) {
    const roll = nextInt(r, 0, 23);
    const lock = pick(r, ['A', 'B', 'C']);
    switch (roll) {
      case 0:
      case 1:
      case 2:
        out.push({
          op: 'IO',
          ms: nextInt(r, 1, 12),
          device: pick(r, ['io', 'printer'] as const),
        });
        break;
      case 3:
        out.push({
          op: 'DISK',
          cylinder: nextInt(r, 0, 199),
          write: nextFloat(r) < 0.5,
        });
        break;
      case 4:
        if (!held.includes(lock)) {
          out.push({ op: 'ACQUIRE', name: lock });
          held.push(lock);
        }
        break;
      case 5:
      case 6:
        if (held.length) out.push({ op: 'RELEASE', name: held.pop()! });
        break;
      case 7:
        out.push({ op: 'SIGNAL', name: 'S' });
        break;
      case 8:
        out.push({ op: 'WAIT', name: 'S' });
        break;
      case 9:
        out.push({
          op: 'SEND',
          channel: 'ch',
          data: `m${i}`,
          nonblocking: nextFloat(r) < 0.5,
        });
        break;
      case 10:
        out.push({
          op: 'RECV',
          channel: 'ch',
          nonblocking: nextFloat(r) < 0.7,
        });
        break;
      case 11:
        out.push({
          op: 'FORK',
          child: [{ op: 'COMPUTE', ms: nextInt(r, 1, 4) }],
        });
        break;
      case 12:
        out.push({ op: 'WAIT_CHILD' });
        break;
      case 13:
        out.push({ op: 'YIELD' });
        break;
      case 14:
        out.push({ op: 'SLEEP', ms: nextInt(r, 1, 9) });
        break;
      case 15:
        out.push(
          { op: 'OPEN', path: `/f${nextInt(r, 0, 3)}`, create: true },
          { op: 'WRITE', content: 'x'.repeat(nextInt(r, 0, 900)) },
          { op: 'READ' },
          { op: 'CLOSE' },
        );
        break;
      case 16:
        out.push(
          { op: 'READ_SHARED', name: 'v', reg: 'a' },
          { op: 'ADD', reg: 'a', value: 1 },
          { op: 'WRITE_SHARED', name: 'v', reg: 'a' },
        );
        break;
      case 17:
        out.push({ op: 'ALLOCATE', pages: nextInt(r, 1, 3) });
        break;
      default:
        if (pages)
          out.push({
            op: 'MEM',
            addr: nextInt(r, 0, pages * pageSize - 1),
            write: nextFloat(r) < 0.4,
          });
        out.push({ op: 'COMPUTE', ms: nextInt(r, 1, 6) });
    }
  }
  while (held.length) out.push({ op: 'RELEASE', name: held.pop()! });
  return out;
}

export function fuzzSpec(r: RngState, i: number, pageSize: number): SpawnSpec {
  const pages = nextInt(r, 0, 8);
  return {
    name: `fuzz${i}`,
    program: fuzzProgram(r, pages, pageSize, nextInt(r, 3, 25)),
    threads:
      nextFloat(r) < 0.25
        ? [fuzzProgram(r, pages, pageSize, nextInt(r, 2, 12))]
        : [],
    priority: nextInt(r, 0, 9),
    queueClass: nextInt(r, 0, 2),
    pages,
  };
}
