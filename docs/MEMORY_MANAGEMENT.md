# Memory management

How memory gets divided: contiguous allocation, buddy system, segmentation, and address translation with a TLB. Demand paging is in [VIRTUAL_MEMORY.md](VIRTUAL_MEMORY.md), eviction in [PAGE_REPLACEMENT.md](PAGE_REPLACEMENT.md).

The live machine only uses paging. The rest exists in separate labs, because one machine can't use all of them at once.

| Topic | Source | Lab tab |
| --- | --- | --- |
| Paging in the live machine | `src/kernel/memory/MemoryManager.ts` | Memory Lab → *Live memory* |
| Contiguous allocation | `src/kernel/memory/ContiguousAllocation.ts` | *Contiguous allocation* |
| Buddy system | `src/kernel/memory/BuddyAllocator.ts` | *Buddy system* |
| Segmentation | `src/kernel/memory/Segmentation.ts` | *Segmentation* |
| Translation, TLB, access time | `src/kernel/memory/AddressTranslation.ts` | *Translation and TLB* |

The tests are in `tests/algorithms/memory.test.ts`.

## Contiguous allocation

Every process gets one unbroken piece of memory, and the free pieces in between are *holes*. It's like parking cars of different lengths along a kerb. Whole processes aren't stored like this any more, but `malloc` still has the same problem.

| Strategy | Which hole |
| --- | --- |
| First Fit | the first that is large enough, by address |
| Best Fit | the smallest that is large enough |
| Worst Fit | the largest |
| Next Fit | as First Fit, but start where the last search stopped |

```text
allocate(size):
    size = round up to the allocation unit
    candidates = holes with length >= size
    if none: fail   (external fragmentation if the total free would have been enough)
    split the chosen hole; keep the rest as a smaller hole
release(owner):
    mark free and merge with free neighbours on both sides
```

### Example

Holes of 100, 500, 200, 300, 600 and requests 212, 417, 112, 426 (the exercise from Silberschatz):

| | 212 | 417 | 112 | 426 |
| --- | --- | --- | --- | --- |
| First Fit | 500 → 288 left | 600 → 183 | 288 → 176 | **refused** |
| Best Fit | 300 → 88 | 500 → 83 | 200 → 88 | 600 → 174 |
| Worst Fit | 600 → 388 | 500 → 83 | 388 → 276 | **refused** |
| Next Fit | 500 → 288 | 600 → 183 | 183 → 71 | **refused** |

Best Fit wins here, but not in general. In experiment C1 (mixed sizes) the average number of refused requests out of 200 operations was First 40.5, Best 39.5, Worst 41.8, Next 40.1. Pretty much a tie.

Translation is trivial (base + limit). The downside is external fragmentation. The lab measures it as 1 − largest hole / total free. Two things people get wrong: an unusable hole is *external* fragmentation, not internal, and holes have to be merged on release.

Allocating is O(h) in the number of holes, releasing O(b) in the number of blocks.

**Compaction** (`compact`) slides all blocks down and reports how many units it moved, which is what it costs. It only works if addresses are bound at run time.

## Buddy system

Block sizes are powers of two, and a block gets split in half until the request just fits, like folding a sheet of paper. The Linux page allocator works this way.

Round the request up to a power of two, take the smallest free block that's big enough and halve it until it matches. On release, merge with the buddy as long as the buddy is completely free.

The buddy of a block at address *a* with size *s* is at *a* XOR *s*, so merging doesn't need a search. Only real buddies merge, not just any two neighbours of the same size.

Example with 1024 units, minimum 32: A asks for 70 → 128 at 0 after 3 splits (58 wasted inside). B asks for 35 → 64 at 128 (29 wasted). C asks for 80 → 128 at 256 (48 wasted).

Merging is fast and there's little external fragmentation, but almost half of a block can be wasted inside. With one free list per size it takes O(log(total / min)) splits or merges. The version here keeps a flat list and scans it, O(b).

## Segmentation

A process is a set of parts (code, data, heap, stack), each with a base, a limit and permissions. `translateSegment` finds the segment, checks `offset < limit`, checks the permission and returns base + offset. That's O(1).

It fits how a program is built and makes sharing and protection easy, but external fragmentation is back. x86 kept segmentation for decades, and the idea of permissions per region lives on in page permissions.

The check is `offset < limit`, not `<=`. The last valid offset is limit − 1.

`compareWithPaging` works out the internal fragmentation and table size paging would need for the same process, and the lab shows both side by side.

## Paging and address translation

Virtual memory is cut into pages and physical memory into frames of the same size, and any page fits in any frame.

page = ⌊address / size⌋, offset = address mod size, physical = frame × size + offset

Address 2500 with 1024-byte pages is page 2, offset 452. If page 2 is in frame 5, the physical address is 5 × 1024 + 452 = **5572**.

There's no external fragmentation, but on average half a page per process is wasted, and the table has to be stored somewhere.

## TLB

With the page table in memory every access would take twice as long, so the TLB caches recent translations.

EAT = h (t + m) + (1 − h)(t + 2m)

With t = 10 ns, m = 100 ns and h = 0.8 that's 0.8 × 110 + 0.2 × 210 = **130 ns**. With k table levels a miss costs t + (k + 1) m.

In the live machine (`MemoryManager.access`):

1. look for (pid, page) in the TLB
2. on a miss, read the page table and add the entry (LRU or FIFO)
3. if the page isn't there, page fault

Switching to another *process* flushes the TLB, unless `tlbAsid` is on. Then entries carry the PID and survive. Threads of the same process don't need a flush. When a page is evicted its TLB entry goes first, otherwise an old translation would point into someone else's frame. The invariant checks look for that.

## Experiments

1. *Contiguous allocation*: load a fragmented example and place a block that fits the total but no single hole. Compact and try again.
2. *Buddy system*: allocate A, B, C as above, free B, then A, and watch when they can merge.
3. *Translation and TLB*: move the hit ratio slider and see when a two-level table gets expensive.

## Limits

Page tables have one level and take up no simulated memory. Pages have no contents, a write only sets the dirty bit. Kernel frames (6 of 48 on the desktop) never get replaced.
