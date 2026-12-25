# Page replacement

| | |
| --- | --- |
| Policies | `chooseVictim` in `src/kernel/memory/ReplacementPolicy.ts`, used by both the live kernel and the lab |
| Lab engine | `src/kernel/memory/PageReplacement.ts` |
| Tests | `tests/algorithms/memory.test.ts` |
| Try it | Memory Lab → *Page replacement*; Algorithm Battle → *Page replacement*; terminal: `pages policy fifo` |

**The problem:** a page is needed, every frame is full. Which page leaves? The wrong answer costs a disk access soon after.

## Common ground

- Frames start empty and fill in index order. Those first faults are *compulsory*.
- fault rate = faults / references; hit ratio = 1 − fault rate.
- Times in this module are logical timestamps from a use counter, so ties cannot occur.
- An access costs O(f) here with f frames; the policy itself adds what is listed below.

## Results on two standard reference strings

| Policy | 1 2 3 4 1 2 5 1 2 3 4 5 (3 frames) | 7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1 (3 frames) |
| --- | ---: | ---: |
| FIFO | 9 | 15 |
| LRU | 10 | 12 |
| Optimal | **7** | **9** |
| Second Chance | 9 | 14 |
| Clock | 9 | 14 |
| LFU | 10 | 11 |
| Random (seed 1) | 9 | 11 |

LRU is *worse* than FIFO on the first string. No online policy wins every time.

---

## FIFO

- **Definition:** evict the page loaded earliest. **Intuition:** a queue; how useful a page is does not matter.
- **Pseudocode:** `victim = argmin(loadedAt)`
- **Worked example** (first string): 1F 2F 3F, 4F evicts 1, 1F evicts 2, 2F evicts 3, 5F evicts 4, 1 hit, 2 hit, 3F evicts 1, 4F evicts 2, 5 hit → 9 faults.
- **Complexity:** O(1) with a queue; O(f) scan here. **Space:** one timestamp per frame.
- **Advantages:** needs nothing on a hit. **Disadvantages:** evicts busy pages; shows Belady's anomaly.
- **Common mistake:** moving a page to the back of the queue on a hit. That is LRU.

### Belady's anomaly

On the first string FIFO has 9 faults with 3 frames and **10 with 4**. More memory, more faults. `findBelady` plots the whole curve. LRU and Optimal are *stack algorithms*: the pages held with f frames are always a subset of those held with f + 1, so they cannot show it. Experiment B3 searched 10,000 random strings: 0.14% show the anomaly under FIFO, 0.06% under Clock, none under LRU or Optimal. It is real, and rare.

## Least Recently Used

- **Definition:** evict the page whose last use is furthest back. **Intuition:** the recent past predicts the near future.
- **Pseudocode:** `victim = argmin(lastUsed)`
- **Complexity:** O(1) with a hash map and a linked list, updated on *every* access; O(f) scan here.
- **Relevance:** exact LRU is too expensive for page tables, so real kernels approximate it. Databases and caches do use it.
- **Advantages:** good with locality. **Disadvantages:** a loop slightly larger than memory defeats it completely. In experiment B1 a loop over 7 pages in 6 frames faults on 200 of 200 references, where Optimal faults on 39.
- **Common mistake:** forgetting that a hit refreshes the page.

## Optimal

- **Definition:** evict the page whose next use is furthest away, or never comes.
- **Pseudocode:** `victim = argmax(nextUse)`; never-used-again pages tie, and the oldest goes.
- **Complexity:** O(f · n) per fault with the forward search used here.
- **Use:** a yardstick. It needs the future, so the live kernel does not offer it: `ONLINE_REPLACEMENT` in `src/kernel/core/SystemConfig.ts` leaves it out.
- **Common mistake:** looking at past use to break the tie.

## Second Chance

- **Definition:** FIFO, but a page with its reference bit set is moved to the tail with the bit cleared.
- **Pseudocode:**

```text
loop:
    p = oldest page
    if p.referenced == 0: evict p
    p.referenced = 0; p.loadedAt = now
```

- **Complexity:** O(f) worst case, when every bit is set: it then behaves like FIFO after one full round.
- **Advantages:** cheap approximation of LRU, one bit. **Disadvantages:** one bit is little information.

## Clock

- **Definition:** the same policy as Second Chance with better bookkeeping. Pages stay put in a ring; a hand moves.
- **Relevance:** the starting point of most real implementations.
- **Complexity:** O(f) worst case, usually far less. **Space:** one bit per frame and one hand.
- **Verified:** a test checks that Clock and Second Chance choose identical victims on 200 random strings.
- **Common mistake:** resetting the hand to 0 after an eviction. It continues from the next frame.

## Least Frequently Used

- **Definition:** evict the page with the fewest references since it was loaded; ties go to the least recently used.
- **Complexity:** O(f) scan here, O(log f) with a heap. **Space:** one counter per frame.
- **Disadvantages:** a page that was popular long ago stays; a new page looks unpopular and is evicted first.
- **Convention:** the count restarts when a page is loaded again. Textbooks differ, so say which you use.

## Random

- **Definition:** evict any resident page. Seeded here, so a run can be repeated.
- **Use:** a baseline. A policy that cannot beat it has no value on that workload.

---

## Dirty pages

A dirty victim must be written back first, which doubles the I/O. The lab accepts write references: type `1w`. The cost model is references × 100 ns + faults × 8 ms + dirty evictions × 8 ms (`DEFAULT_COSTS`).

## Interactive experiments

1. Enter `1 2 3 4 1 2 5 1 2 3 4 5` and step through it with 3, then 4 frames under FIFO.
2. Enter a loop of 5 pages with 4 frames. Compare LRU with Optimal. Then use 5 frames.
3. Challenges → *Summon Belady* and *Page fault budget*.
4. Kernel Inspector → filter `PAGE_EVICTED` on the live machine. The explanation lists each candidate with its timestamp.

## Differences between the lab and the live machine

In the live machine loading takes disk time, other processes run meanwhile, pinned and busy frames are not candidates, and replacement is global. The lab isolates the policy, so that a hand calculation can be checked.
