# Virtual memory and demand paging

| | |
| --- | --- |
| Implementation | `src/kernel/memory/MemoryManager.ts`, swap I/O in `src/kernel/io/IOManager.ts` |
| Tests | `tests/integration/kernel.test.ts`, `tests/scenarios/fuzz.test.ts` |
| Try it | Memory Lab → *Live memory*; Guided Labs → *Paging and virtual memory*; terminal: `frames 12`, `free`, `pages <pid>` |

## Definition and intuition

A page is brought into memory only when it is touched. Your desk holds the few books you are reading; the rest stay on the shelf, and fetching one takes a walk. Real systems start programs instantly this way, and run programs larger than memory.

## What happens on a memory reference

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

Points worth noticing in the code:

- The program counter does **not** advance on a fault. The reference is retried, as on real hardware. It is counted once (`Thread.faulting`).
- The faulting thread is WAITING, so other processes run while the disk works. That is why multiprogramming hides I/O.
- A loaded page is **pinned** until its thread has retried. Without the pin, two processes could steal each other's page forever before either used it.
- If two threads fault on the same page, the second joins the load in progress.
- If every frame is pinned or busy, the thread waits for a frame.

The disk used for paging is the same modelled disk that files use. Swap slots occupy the upper 40% of the cylinders, file blocks the lower 60%, so heavy paging visibly slows file access.

## Mathematics

Effective access time with fault rate p: **(1 − p) × memory + p × fault time**.

With memory 100 ns and a fault of 8 ms, p = 1/1000 gives 0.999 × 100 + 0.001 × 8,000,000 ≈ **8,100 ns**, an 81-fold slowdown. To stay within 10% of memory speed, p must be below 10 / 7,999,900 ≈ 1.25 × 10⁻⁶, fewer than one fault in 799,990 references.

## Locality, working set, thrashing

The **working set** W(t, Δ) is the set of pages used in the last Δ references. `workingSetSizes` in `src/kernel/memory/PageReplacement.ts` computes it, and the page replacement lab plots it. Generated programs (`makeProgram` in `src/kernel/core/Workloads.ts`) use a drifting three-page working set, because uniformly random references would have no locality for a policy to exploit.

**Thrashing** begins when the sum of working sets exceeds memory. Then everybody waits for pages and the CPU idles. The `thrashing` scenario produces 48 faults for 50 references at 13.8% CPU use.

Experiment F4 shows the classic curve with a fixed 24 frames and 8 pages per process:

| Processes | CPU use | Fault rate |
| ---: | ---: | ---: |
| 1 | 41.9% | 12.9% |
| 2 | 59.1% | 13.0% |
| 4 | **71.8%** | 17.0% |
| 8 | 66.9% | 36.3% |
| 12 | 55.7% | 51.1% |

An operating system that sees an idle CPU and admits *more* processes makes this worse. The cure is fewer processes or more frames: in F1, going from 8 to 48 frames shortened the run from 1583 ms to 940 ms.

## Growth, swapping, resizing

- `ALLOCATE` and `FREE` add or remove pages at the end of the address space. Backing store is reserved in advance, so a process can never fault on a page with nowhere to live.
- *Suspend* swaps the whole process out.
- `frames <n>` changes physical memory while the machine runs; surplus frames are evicted properly.

## Complexity

A TLB lookup is O(entries), a page-table lookup O(1), choosing a victim O(frames).

## Advantages and disadvantages

| For | Against |
| --- | --- |
| Programs larger than memory | A fault costs about 10⁴ to 10⁵ memory accesses |
| Fast start, no waste on unused pages | Performance depends on locality |
| No external fragmentation | Page tables and a TLB are needed |

## Common mistakes

- "A TLB miss is a page fault." Usually the page is resident and only the translation was not cached.
- "More processes always raise CPU use." See the table above.
- Forgetting the write-back when computing the cost of evicting a dirty page.

## Assumptions and limits

Replacement is global: any process's page can be the victim. There is no prefetching, no copy-on-write, no shared pages between processes and no memory-mapped files. All pages start on disk, so the first touch always faults.
