# File system

| | |
| --- | --- |
| Tree and inodes | `src/kernel/filesystem/VirtualFileSystem.ts` |
| Block allocation | `src/kernel/filesystem/BlockAllocator.ts` |
| Descriptors and disk traffic | `src/kernel/filesystem/FileManager.ts` |
| Isolated lab | `src/kernel/filesystem/AllocationLab.ts` |
| Tests | `tests/algorithms/deadlock-disk-files.test.ts`, `tests/integration/storage.test.ts` |
| Try it | Files; Text Editor; Disk Lab → *File allocation*; terminal: `ls -l`, `write`, `cat` |

No file on your computer is read or written. The virtual disk has 256 blocks of 256 bytes.

## Structure

```mermaid
flowchart LR
  FD["open-file entry<br/>fd 3"] --> I["inode<br/>size, times, permissions"]
  D["directory<br/>name → inode"] --> I
  I --> X["index block 40"] --> B1["block 41"] & B2["block 42"] & B3["block 97"]
  BM["bitmap: one bit per block"] -.-> X
```

A directory maps names to inode numbers. An inode knows everything about a file except its name. The free-space **bitmap** has one entry per block.

## What saving a file does

1. `open` resolves the path from the root and creates a descriptor.
2. `write` calculates the blocks needed, plans an allocation on a *copy* of the bitmap, and commits it only if everything fits. A failed write leaves the old file untouched.
3. The blocks become disk requests on the modelled disk, and the process sleeps until all are done.
4. `close` drops the descriptor.

X-Ray shows this chain when you save in the Text Editor.

---

## Allocation methods

| | Contiguous | Linked | Indexed |
| --- | --- | --- | --- |
| Idea | one run of blocks | each block points to the next | an index block lists them all |
| Real-world relatives | extents, optical discs | FAT | UNIX inodes |
| Reads for logical block *i* | 1 | *i* + 1 | 2 (index, then data) |
| Space overhead | none | one pointer per block | one block per file |
| External fragmentation | **yes** | no | no |
| Growing a file | may need a move | easy | easy until the index is full |
| Losing one block | loses that block | loses the rest of the file | losing the index loses everything |

**Pseudocode** (`planAllocation`):

```text
contiguous: scan the bitmap for the first run of n free blocks
linked:     take the first n free blocks anywhere
indexed:    take n + 1; the first becomes the index
```

**Worked example.** A four-block file, read block 3 (the fourth): contiguous reads 1 block, linked 4, indexed 2.

- **Complexity:** O(blocks) to allocate by scanning the bitmap, O(blocks) space for the bitmap.
- **Common mistakes:** forgetting the index block when counting used blocks; charging the linked method one read for direct access; forgetting that a one-byte file occupies a whole block.

## Mathematics of indexed files

With block size B and pointer size P, one index block holds B / P pointers. With d direct, one single, one double and one triple indirect pointer, the largest file is (d + p + p² + p³) × B where p = B / P. Exam Mode generates these. The live file system uses a single index block.

## Interactive experiments

1. Disk Lab → *File allocation*: create and delete files until contiguous allocation fails with free blocks left. Switch to linked and repeat.
2. Compare the head travel for reading the same file under each method.
3. Save a file in the Text Editor with X-Ray open.

## Persistence

The live file system is exported as paths, contents and read-only flags, stored in IndexedDB (`src/storage/db.ts`), and rebuilt on the next boot. Rebuilding runs allocation again, so a damaged image cannot corrupt the bitmap, but block positions may differ after a restart.

## Assumptions and limits

- Permissions are one read-only flag; there are no users. A folder that contains a read-only file cannot be deleted.
- Directory entries and inodes occupy no blocks, and pointers inside linked blocks are not charged.
- There is no journal, no buffer cache and no hard or symbolic links. A journal is an exercise in [CHALLENGES.md](CHALLENGES.md).
- `read` and `write` work on the whole file; there is no seek position.
