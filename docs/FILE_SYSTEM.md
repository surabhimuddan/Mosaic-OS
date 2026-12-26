# File system

- Tree and inodes: `src/kernel/filesystem/VirtualFileSystem.ts`
- Block allocation: `src/kernel/filesystem/BlockAllocator.ts`
- Descriptors and disk traffic: `src/kernel/filesystem/FileManager.ts`
- Lab: `src/kernel/filesystem/AllocationLab.ts`
- Tests: `tests/algorithms/deadlock-disk-files.test.ts`, `tests/integration/storage.test.ts`
- Try it: Files, Text Editor, Disk Lab → *File allocation*, or `ls -l`, `write` and `cat` in the terminal

The virtual disk has 256 blocks of 256 bytes. It never reads or writes real files on your computer.

```mermaid
flowchart LR
  FD["open-file entry<br/>fd 3"] --> I["inode<br/>size, times, permissions"]
  D["directory<br/>name → inode"] --> I
  I --> X["index block 40"] --> B1["block 41"] & B2["block 42"] & B3["block 97"]
  BM["bitmap: one bit per block"] -.-> X
```

A directory maps names to inode numbers. The inode knows everything about a file except its name. The *bitmap* has one entry per block and says which ones are free.

## Saving a file

1. `open` follows the path from the root and creates a descriptor.
2. `write` works out how many blocks it needs and plans them on a *copy* of the bitmap. Only if everything fits does it become real, so a failed write leaves the old file alone.
3. The blocks turn into disk requests, and the process sleeps until they're all done.
4. `close` drops the descriptor.

Save something in the Text Editor with X-Ray open to watch this happen.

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

How `planAllocation` does it:

```text
contiguous: scan the bitmap for the first run of n free blocks
linked:     take the first n free blocks anywhere
indexed:    take n + 1; the first becomes the index
```

Example: to read the fourth block of a file (block 3), contiguous reads 1 block, linked 4 and indexed 2.

When you count used blocks, don't forget the index block, and remember that a file with one byte still takes a whole block. Allocating is O(blocks) because it scans the bitmap.

## How big can an indexed file get?

With block size B and pointer size P, an index block holds p = B / P pointers. With d direct pointers plus one single, one double and one triple indirect pointer the limit is (d + p + p² + p³) × B. Exam Mode has questions like this. The live file system only uses a single index block.

## Experiments

1. Disk Lab → *File allocation*: create and delete files until contiguous allocation fails even though blocks are free. Switch to linked and repeat.
2. Compare the head movement for reading the same file with each method.
3. Save a file in the Text Editor with X-Ray open.

## Saving between visits

Paths, contents and read-only flags go into IndexedDB (`src/storage/db.ts`) and the disk is rebuilt from them on the next boot. Allocation runs again, so a broken image can't mess up the bitmap, but files may end up on other blocks.

## Limits

- The only permission is a read-only flag, there are no users. A folder with a read-only file in it can't be deleted.
- Directory entries and inodes use no blocks, and pointers inside linked blocks aren't counted.
- No journal, no buffer cache, no links. A journal is an exercise in [CHALLENGES.md](CHALLENGES.md).
- `read` and `write` always handle the whole file.
