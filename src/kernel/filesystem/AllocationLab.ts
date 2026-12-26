import type { FileAllocationId } from '../core/SystemConfig';
import {
  directAccessBlocks,
  freeSpace,
  markExtent,
  planAllocation,
  sequentialAccessBlocks,
  type Extent,
  type FreeSpace,
} from './BlockAllocator';

export type FileOp = { type: 'create'; name: string; blocks: number } | { type: 'delete'; name: string };

export interface FileLabState {
  strategy: FileAllocationId;
  bitmap: boolean[];
  files: { name: string; extent: Extent }[];
  log: { text: string; ok: boolean }[];
}

/** Apply create and delete operations to an isolated disk under one allocation strategy. */
export function runFileOps(ops: FileOp[], strategy: FileAllocationId, totalBlocks: number): FileLabState {
  const st: FileLabState = {
    strategy,
    bitmap: Array.from({ length: totalBlocks }, () => false),
    files: [],
    log: [],
  };
  for (const op of ops) {
    const at = st.files.findIndex((f) => f.name === op.name);
    if (op.type === 'create') {
      if (at >= 0) {
        st.log.push({ ok: false, text: `${op.name} already exists` });
        continue;
      }
      const plan = planAllocation(st.bitmap, op.blocks, strategy);
      if (!plan.ok) {
        st.log.push({ ok: false, text: `create ${op.name} (${op.blocks}): ${plan.reason}` });
        continue;
      }
      markExtent(st.bitmap, plan.extent, true);
      st.files.push({ name: op.name, extent: plan.extent });
      const { blocks, indexBlock } = plan.extent;
      st.log.push({
        ok: true,
        text: `create ${op.name} (${op.blocks}): blocks ${blocks.join(', ')}${indexBlock === null ? '' : `, index block ${indexBlock}`}`,
      });
    } else if (at < 0)
      // Refused by this strategy earlier. That failure is already counted.
      st.log.push({ ok: true, text: `${op.name} was never stored, so there is nothing to delete` });
    else {
      markExtent(st.bitmap, st.files[at].extent, false);
      st.files.splice(at, 1);
      st.log.push({ ok: true, text: `delete ${op.name}: its blocks return to the free list` });
    }
  }
  return st;
}

export interface AccessCost {
  sequentialReads: number;
  /** Total head travel in blocks for the sequential read. */
  sequentialSeek: number;
  directReads: number;
  overheadBlocks: number;
}

export function accessCost(e: Extent, strategy: FileAllocationId, logicalBlock: number): AccessCost {
  const seq = sequentialAccessBlocks(e);
  return {
    sequentialReads: seq.length,
    sequentialSeek: seq.slice(1).reduce((a, b, i) => a + Math.abs(b - seq[i]), 0),
    directReads: directAccessBlocks(e, logicalBlock, strategy).length,
    overheadBlocks: e.indexBlock === null ? 0 : 1,
  };
}

export const labFreeSpace = (s: FileLabState): FreeSpace => freeSpace(s.bitmap);
