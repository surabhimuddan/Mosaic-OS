# Memory management

This page covers dividing memory: contiguous allocation, the buddy system, segmentation, and address translation with a TLB. Demand paging is in [VIRTUAL_MEMORY.md](VIRTUAL_MEMORY.md), eviction in [PAGE_REPLACEMENT.md](PAGE_REPLACEMENT.md).

**What the live machine uses:** paging only. Contiguous allocation, buddy and segmentation exist as isolated laboratories, because one machine cannot use all of them at once and pretending otherwise would teach the wrong thing.

| Topic | Source | Lab tab |
| --- | --- | --- |
| Paging in the live machine | `src/kernel/memory/MemoryManager.ts` | Memory Lab → *Live memory* |
| Contiguous allocation | `src/kernel/memory/ContiguousAllocation.ts` | *Contiguous allocation* |
| Buddy system | `src/kernel/memory/BuddyAllocator.ts` | *Buddy system* |
| Segmentation | `src/kernel/memory/Segmentation.ts` | *Segmentation* |
| Translation, TLB, access time | `src/kernel/memory/AddressTranslation.ts` | *Translation and TLB* |

Tests for all of it: `tests/algorithms/memory.test.ts`.

---

## Contiguous allocation

- **Definition:** each process gets one unbroken range of memory. Free ranges are *holes*.
- **Intuition:** parking cars of different lengths along a kerb.
- **Relevance:** heap allocators (`malloc`) face the same problem today, even though whole processes no longer do.

### The four strategies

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

### Worked example

Holes of 100, 500, 200, 300, 600; requests 212, 417, 112, 426 (Silberschatz's exercise):

| | 212 | 417 | 112 | 426 |
| --- | --- | --- | --- | --- |
| First Fit | 500 → 288 left | 600 → 183 | 288 → 176 | **refused** |
| Best Fit | 300 → 88 | 500 → 83 | 200 → 88 | 600 → 174 |
| Worst Fit | 600 → 388 | 500 → 83 | 388 → 276 | **refused** |
| Next Fit | 500 → 288 | 600 → 183 | 183 → 71 | **refused** |

Best Fit wins here. It does not win in general: in experiment C1 (mixed sizes) the average number of refused requests in 200 operations was First 40.5, Best 39.5, Worst 41.8, Next 40.1, which is nearly a tie.

- **Complexity:** O(h) in the number of holes to allocate, O(b) to release; O(b) space.
- **Advantages:** trivial translation (base and limit). **Disadvantages:** external fragmentation, and compaction must move live memory.
- **Fragmentation index here:** 1 − largest hole / total free.
- **Common mistakes:** calling it internal fragmentation when a hole is unusable; forgetting to merge holes on release.

**Compaction** (`compact`) slides every block down and reports how many units moved, which is its cost. It works only with run-time address binding.

---

## Buddy system

- **Definition:** block sizes are powers of two; a block is split into two *buddies* until it just fits.
- **Intuition:** folding a sheet of paper in half until the note fits.
- **Relevance:** the Linux kernel's page allocator.
- **Steps:** round the request up to a power of two; take the smallest free block that is large enough; halve it until it matches. On release, merge with the buddy while the buddy is entirely free.

The buddy of a block at address *a* with size *s* is at *a* XOR *s*. That is why merging needs no search.

**Worked example** (1024 units, minimum 32): A asks for 70 → gets 128 at 0 after 3 splits (58 lost inside). B asks for 35 → 64 at 128 (29 lost). C asks for 80 → 128 at 256 (48 lost).

- **Complexity:** O(log(total / min)) splits or merges with free lists per size. This implementation keeps a flat list of leaves and scans it, O(b).
- **Advantages:** fast merging, little external fragmentation. **Disadvantages:** up to almost half of a block can be internal waste.
- **Common mistake:** merging any two neighbours of equal size. Only true buddies merge.

---

## Segmentation

- **Definition:** a process is a set of logical parts (code, data, heap, stack), each with a base, a limit and permissions.
- **Steps:** `translateSegment` looks up the segment, checks `offset < limit`, checks the permission, then returns base + offset.
- **Relevance:** x86 kept it for decades; its idea of permissions per region survives in page permissions.
- **Complexity:** O(1) per translation, one table entry per segment.
- **Advantages:** matches the program's structure, easy sharing and protection. **Disadvantages:** external fragmentation again.
- **Common mistakes:** checking `offset <= limit`; the last valid offset is limit − 1.

`compareWithPaging` computes the internal fragmentation and table size paging would need for the same process. The lab shows both next to each other.

---

## Paging and address translation

- **Definition:** virtual memory is cut into pages, physical memory into frames of the same size. Any page fits in any frame.
- **Mathematics:** page = ⌊address / size⌋, offset = address mod size, physical = frame × size + offset.
- **Worked example:** address 2500 with 1024-byte pages is page 2, offset 452. If page 2 is in frame 5, the physical address is 5 × 1024 + 452 = **5572**.
- **Complexity:** O(1); the table has one entry per page.
- **Advantages:** no external fragmentation. **Disadvantages:** internal fragmentation of half a page per process on average, and a table to store.

## Translation Lookaside Buffer

The TLB caches recent translations, because a page table in memory would double the cost of each access.

EAT = h (t + m) + (1 − h)(t + 2m)

With t = 10 ns, m = 100 ns and h = 0.8 this is 0.8 × 110 + 0.2 × 210 = **130 ns**. With k table levels a miss costs t + (k + 1) m.

In the live machine (`MemoryManager.access`):

1. look for (pid, page) in the TLB;
2. on a miss read the page table and insert the entry, replacing by LRU or FIFO;
3. if the page is absent, take a page fault.

A switch to another *process* flushes the TLB unless `tlbAsid` is on, in which case entries carry the PID and survive. When a page is evicted its TLB entry is removed first; otherwise a stale translation would point into somebody else's frame. The invariant checker verifies this.

**Common mistakes:** flushing on a switch between threads of one process; adding fault time to a TLB miss that is not a fault.

## Interactive experiments

1. *Contiguous allocation*: load a fragmented example, then try to place a block that fits the total but no hole. Compact and retry.
2. *Buddy system*: allocate A, B, C as above, free B, then A, and watch when merging becomes possible.
3. *Translation and TLB*: move the hit ratio slider and see when a two-level table becomes expensive.

## Assumptions

Page tables are single-level and cost no simulated memory. Pages have no contents: a write only sets the dirty bit. Kernel frames (6 of 48 on the desktop) are never replaced.
