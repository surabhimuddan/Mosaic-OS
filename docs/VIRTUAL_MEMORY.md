# Virtual memory and demand paging

- Code: `src/kernel/memory/MemoryManager.ts`, swap I/O in `src/kernel/io/IOManager.ts`
- Tests: `tests/integration/kernel.test.ts`, `tests/scenarios/fuzz.test.ts`
- Try it: Memory Lab → *Live memory*, Guided Labs → *Paging and virtual memory*, or `frames 12`, `free` and `pages <pid>` in the terminal

A page is only loaded when it's touched. Your desk has the few books you're reading, the rest stay on the shelf, and getting one means a walk. That's how programs start quickly and can be bigger than memory.

## A memory reference

```mermaid
flowchart TB
  A["MEM address"] --> B{inside the address space?}
  B -->|no| X["segmentation fault<br/>process ends, code 139"]
  B -->|yes| C{TLB hit?}
  C -->|yes| Z[access, set reference and dirty bits]
  C -->|no| D{present bit set?}
  D -->|yes| E[fill the TLB] --> Z
  D -->|no| F["page fault: block the thread"]
  F --> G{free frame?}
  G -->|yes| J[read the page from disk]
  G -->|no| H[choose a victim, clear its present bit and TLB entry]
  H --> I{victim dirty?}
  I -->|yes| W[write it back] --> J
  I -->|no| J
  J --> K["frame mapped and pinned, thread READY"]
  K --> L[the same instruction is retried] --> A
```

Some details from the code:

- The program counter does **not** move on a fault. The reference is retried, like on real hardware, but only counted once (`Thread.faulting`).
- The faulting thread is WAITING, so others run while the disk works. That's why multiprogramming hides I/O.
- A loaded page stays **pinned** until its thread has retried. Without that, two processes could steal each other's page forever.
- If two threads fault on the same page, the second one joins the load that's already running.
- If every frame is pinned or busy, the thread waits for one.

Paging uses the same disk as files. Swap has the upper 40% of the cylinders and files the lower 60%, so heavy paging makes file access visibly slower.

## The math

Effective access time with fault rate p: **(1 − p) × memory + p × fault time**

With 100 ns memory and 8 ms per fault, p = 1/1000 gives 0.999 × 100 + 0.001 × 8,000,000 ≈ **8,100 ns**, 81 times slower. To stay within 10% of memory speed, p has to be below 10 / 7,999,900 ≈ 1.25 × 10⁻⁶, so less than one fault in 799,990 references.

## Working sets and thrashing

The *working set* W(t, Δ) is the set of pages used in the last Δ references. `workingSetSizes` in `src/kernel/memory/PageReplacement.ts` computes it and the lab plots it. Generated programs (`makeProgram` in `src/kernel/core/Workloads.ts`) use a drifting working set of three pages, because with purely random references no policy could do anything useful.

*Thrashing* starts when the working sets together don't fit in memory any more. Everyone waits for pages and the CPU has nothing to do. The `thrashing` scenario gets 48 faults for 50 references at 13.8% CPU use.

Experiment F4 shows the classic curve, with 24 frames and 8 pages per process:

| Processes | CPU use | Fault rate |
| ---: | ---: | ---: |
| 1 | 41.9% | 12.9% |
| 2 | 59.1% | 13.0% |
| 4 | **71.8%** | 17.0% |
| 8 | 66.9% | 36.3% |
| 12 | 55.7% | 51.1% |

If an OS sees the idle CPU and lets *more* processes in, it gets worse. What helps is fewer processes or more frames. In F1, going from 8 to 48 frames took the run from 1583 ms down to 940 ms.

## Growing, swapping, resizing

- `ALLOCATE` and `FREE` add or remove pages at the end of the address space. Backing store is reserved up front, so every page has a place to live.
- *Suspend* swaps the whole process out.
- `frames <n>` changes physical memory while the machine runs. Extra frames are evicted properly.

A TLB lookup is O(entries), the page table O(1), picking a victim O(frames).

## Common mix-ups

- A TLB miss isn't a page fault. Usually the page is in memory and only the translation wasn't cached.
- More processes don't always mean more CPU use, see the table.
- Evicting a dirty page also costs a write. Easy to forget in calculations.

## Limits

Replacement is global, so any process can lose a page. No prefetching, copy-on-write, shared pages or mapped files. All pages start on disk, so the first touch always faults.
