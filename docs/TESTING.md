# Testing

```bash
npm test
```

```bash
npm run lint
```

```bash
npm run typecheck
```

The browser tests run against the production build and need Chromium once:

```bash
npx playwright install chromium
```

```bash
npm run build
```

```bash
npm run test:e2e
```

If you already have Chrome or Chromium somewhere, set `PLAYWRIGHT_CHROMIUM` to its path instead.

That's about 370 tests with Vitest and 20 in the browser. CI runs all of them on every push.

## What's where

- `tests/algorithms`: problems solved by hand, plus rules that hold for any input (Optimal is never beaten, memory blocks always cover all of memory, every disk request is served once).
- `tests/algorithms/reference-scheduler.ts`: two simple schedulers that go millisecond by millisecond. They have to agree with the kernel on 300 random workloads per policy: seven policies with CPU only, and FCFS, RR, SRTF, MLQ and MLFQ with I/O. Aging isn't covered here, only by the hand-solved cases.
- `tests/algorithms/independent.test.ts`: simple versions of FIFO, LRU, Optimal, LFU and Clock on 500 random strings each, and formulas for the head movement of five disk algorithms.
- `tests/algorithms/concurrency.test.ts`: tries every interleaving of the small sync programs.
- `tests/scenarios/fuzz.test.ts`: random machines, programs and user actions. No invariant may break and replays have to match.
- `tests/integration`: the subsystems together, the worker protocol, storage, and 3,600 random actions on the kernel host.
- `tests/unit`: the exam generator, labs and challenges (every challenge has to be solvable), fixed bugs, and whether paths and links in these docs exist.
- `tests/ui`: the React desktop in jsdom with a real kernel.
- `tests/e2e`: a full session in the browser, layouts at eight sizes, accessibility of every app, the security headers.

## Invariants

`src/kernel/debugging/Invariants.ts` has 17 rules that must hold between any two events. For example:

- a thread is on at most one CPU
- busy + idle + switching time = elapsed time
- turnaround = CPU + ready + blocked + suspended
- page tables and frames agree on who owns what
- no TLB entry points to a page that isn't in memory
- a disk block is only allocated once

The fuzz tests check them after every event. You can also run them on the live machine in Kernel Inspector → *Invariants*.

## Why a second scheduler?

Hand-solved cases only cover what I thought of. If two programs written in different ways agree on thousands of random inputs, they'd need to have the same bug to both be wrong. The reference is a plain loop over milliseconds and shares no code with the engine.

It paid off: it found that MLFQ didn't demote a burst that ended *exactly* on its time slice. None of the hand-solved cases had that.

## Bugs worth remembering

- Continuing a branch from the past could stop the machine ("time ran backwards"), because it started with the clock of the live run. Every test had stopped right after branching.
- Big apps never opened on slow computers. `React.lazy` renders at low priority, and every update of the machine restarted it. See `src/desktop/deferred.tsx`.
- After restoring a backup, the old page could still save over it before the reload. Writes are blocked in between now (`src/storage/db.ts`).
- Keys pressed right after the desktop appeared got lost, because the shortcuts were attached 150–390 ms too late.
- After a lot of clicking, windows covered the launcher, because every focus raises the z-index.

## Adding a test

- New algorithm: one hand-solved case, one rule and the edge cases in `tests/algorithms`.
- Bug: reproduce it in `tests/unit/regressions.test.ts`, see it fail, then fix it.
- Kernel feature: add it to `fuzzProgram` in `src/kernel/core/Workloads.ts` so the fuzz tests use it.

## Not tested

Firefox, Safari, Windows, real phones and screen readers (only the automatic accessibility rules). The browser tests use Chromium on Linux.
