# Page replacement

- Policies: `chooseVictim` in `src/kernel/memory/ReplacementPolicy.ts`, used by the live kernel and the lab
- Lab engine: `src/kernel/memory/PageReplacement.ts`
- Tests: `tests/algorithms/memory.test.ts`
- Try it: Memory Lab → *Page replacement*, Algorithm Battle → *Page replacement*, or `pages policy fifo` in the terminal

A page is needed and every frame is full. Which one has to go? Get it wrong and you pay for another disk access soon after.

Frames start empty and fill up in order, and those first faults are *compulsory*. Fault rate = faults / references, hit ratio = 1 − fault rate. "Time" here is a counter that goes up with every use, so there are no ties. All policies scan the frames, O(f), unless it says otherwise.

## Two standard reference strings

| Policy | 1 2 3 4 1 2 5 1 2 3 4 5 (3 frames) | 7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1 (3 frames) |
| --- | ---: | ---: |
| FIFO | 9 | 15 |
| LRU | 10 | 12 |
| Optimal | **7** | **9** |
| Second Chance | 9 | 14 |
| Clock | 9 | 14 |
| LFU | 10 | 11 |
| Random (seed 1) | 9 | 11 |

LRU is *worse* than FIFO on the first one. No online policy wins every time.

## FIFO

Evict the page that was loaded first, no matter how useful it is.

First string: 1F 2F 3F, 4F evicts 1, 1F evicts 2, 2F evicts 3, 5F evicts 4, 1 hit, 2 hit, 3F evicts 1, 4F evicts 2, 5 hit → 9 faults.

It doesn't have to do anything on a hit, and with a queue it's O(1). But it throws out busy pages, and it has Belady's anomaly. If you move a page to the back on a hit, you've built LRU, not FIFO.

### Belady's anomaly

On the first string FIFO has 9 faults with 3 frames and **10 with 4**. More memory, more faults. `findBelady` plots the whole curve.

LRU and Optimal are *stack algorithms*: the pages held with f frames are always a subset of the ones held with f + 1, so it can't happen to them. Experiment B3 tried 10,000 random strings. FIFO shows the anomaly in 0.14%, Clock in 0.06%, LRU and Optimal never. So it's real, but rare.

## LRU

Evict the page that hasn't been used for the longest time, hoping the recent past predicts the near future.

With a hash map and a linked list it's O(1), but that has to be updated on *every* access. Too expensive for page tables, so real kernels only approximate it. Databases and caches do use it.

A loop slightly bigger than memory breaks it completely. In experiment B1, looping over 7 pages in 6 frames faults on 200 of 200 references. Optimal gets 39.

## Optimal

Evict the page whose next use is furthest away, or that's never used again. If several are never used again, the oldest goes.

It needs to know the future, so it's only good for comparing. The live kernel doesn't offer it (`ONLINE_REPLACEMENT` in `src/kernel/core/SystemConfig.ts`). Looking ahead makes it O(f · n) per fault.

## Second Chance

FIFO, but a page with its reference bit set goes to the back of the queue with the bit cleared.

```text
loop:
    p = oldest page
    if p.referenced == 0: evict p
    p.referenced = 0; p.loadedAt = now
```

A cheap version of LRU with one bit per page. If every bit is set, it goes around once and ends up as FIFO.

## Clock

The same policy with better bookkeeping: the pages stay where they are in a ring and a hand moves. Most real implementations start from this. A test checks that Clock and Second Chance pick the same victims on 200 random strings.

After an eviction the hand continues from the next frame. It doesn't go back to 0.

## LFU

Evict the page with the fewest references since it was loaded. Ties go to the least recently used one.

A page that was popular a long time ago stays, and a new page looks unpopular and gets thrown out first. The count restarts when a page is loaded again. Textbooks differ on that, so say which version you use.

## Random

Any page, with a seed so the run can be repeated. It's the baseline. A policy that can't beat it isn't worth much on that workload.

## Dirty pages

A dirty victim has to be written back first, which doubles the I/O. In the lab you can mark writes with a `w`, like `1w`. The cost is references × 100 ns + faults × 8 ms + dirty evictions × 8 ms (`DEFAULT_COSTS`).

## Experiments

1. Step through `1 2 3 4 1 2 5 1 2 3 4 5` under FIFO with 3 frames, then 4.
2. Loop over 5 pages with 4 frames and compare LRU with Optimal. Then use 5 frames.
3. Challenges → *Summon Belady* and *Page fault budget*.
4. Kernel Inspector → filter `PAGE_EVICTED` on the live machine. The explanation lists every candidate.

## Lab vs. live machine

In the live machine loading takes disk time, other processes run in between, pinned and busy frames can't be picked, and replacement is global. The lab leaves all that out so you can check a calculation done by hand.
