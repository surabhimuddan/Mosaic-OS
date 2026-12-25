# Testing

Actual results with dates and counts are in [TEST_REPORT.md](../TEST_REPORT.md). This page explains what is tested and why you may trust it.

## Commands

```bash
npm test
```

```bash
npm run lint
```

```bash
npm run typecheck
```

The browser tests need a production build and, once, a Chromium for Playwright:

```bash
npx playwright install chromium
```

```bash
npm run build
```

```bash
npm run test:e2e
```

If Chromium is already installed elsewhere, set the variable `PLAYWRIGHT_CHROMIUM` to its path instead.

## The layers

| Layer | Folder | What it proves |
| --- | --- | --- |
| Golden cases | `tests/algorithms` | Results equal hand-solved textbook problems |
| Differential | `tests/algorithms/reference-scheduler.ts` | Two independent tick-by-tick schedulers agree with the kernel on 300 random workloads per policy: seven policies on CPU-only work, and FCFS, RR, SRTF, MLQ and MLFQ with I/O. Aging relies on golden cases and properties |
| Independent | `tests/algorithms/independent.test.ts` | List-based FIFO, LRU, Optimal, LFU and Clock give the same faults on 500 strings each; closed formulas give the same head movement on 500 request sets for five disk algorithms |
| Properties | `tests/algorithms`, `tests/unit` | Laws hold on random input: Optimal is never beaten, memory blocks always tile memory, every disk request is served once |
| Exhaustive | `tests/algorithms/concurrency.test.ts` | Every interleaving of the small concurrency programs was visited |
| Fuzzing | `tests/scenarios/fuzz.test.ts` | Random machines, programs and user interference never break an invariant, and replays match |
| Integration | `tests/integration` | Subsystems work together; the worker protocol; storage; 3,600 random actions on the kernel host (run, step, peek, branch, save, restore) with all invariants checked after each |
| Education | `tests/unit/education.test.ts`, `tests/unit/labs.test.ts` | Generated exam answers are right, every challenge can be solved, every lab is complete |
| Components | `tests/ui` | The React desktop with a real kernel in the same thread |
| Browser | `tests/e2e` | A complete user journey, layouts at eight sizes, accessibility of every app |
| Documentation | `tests/unit/docs.test.ts` | Source paths and links in these documents exist |

## Invariants

`src/kernel/debugging/Invariants.ts` states 17 laws that must hold between any two events, for example:

- a thread is on at most one CPU;
- busy + idle + switching time equals elapsed time;
- turnaround = CPU + ready + blocked + suspended;
- page tables and frames agree about who owns what;
- no TLB entry refers to an absent page;
- each disk block is allocated once.

The fuzz tests check them after every event. You can check the live machine yourself in Kernel Inspector → *Invariants*.

## Why a differential test

Golden cases check the examples somebody thought of. Two programs written differently that agree on thousands of random inputs are much stronger evidence, because they would have to contain the *same* mistake. The reference is a plain loop over milliseconds with no event queue and shares no code with the engine.

It paid off: extending the reference to MLFQ with I/O revealed that a burst ending *exactly* on its allotment was not demoted. The golden cases had no such example.

## Writing a new test

1. An algorithm: add one hand-solved case, one property and the edge cases to `tests/algorithms`.
2. A bug: reproduce it first in `tests/unit/regressions.test.ts`, watch it fail, then fix it.
3. A kernel feature: extend `fuzzProgram` in `src/kernel/core/Workloads.ts`, so that the fuzz tests use it, and add an invariant if there is a law.

## What is not tested

Firefox, Safari and real phones; screen readers, beyond automated accessibility rules; Windows. The end-to-end tests run Chromium on Linux.
