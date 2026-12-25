# Test report

Run on 2026-12-25 in a Linux container: Node 22.24, Chromium through Playwright 1.66, Vitest 5.1. Only commands that were really executed are listed.

## Final run

| Command | Result |
| --- | --- |
| `npm run lint` | No errors, no warnings |
| `npm run typecheck` | No errors |
| `npm test` | 17 files, **353 tests passed**, 0 failed, 0 skipped |
| `npm run build` | Passes. Main script 612 KB (194 KB compressed), kernel worker 175 KB; apps load on demand |
| `npm run test:e2e` | **14 of 14 passed** against the production build, under the security headers of the deployed site, and 42 of 42 with eight browsers at once on four processors |
| `npm run experiments` | 15 experiments, 34,975 measurements |
| `npm run benchmark`, `npm run benchmark:browser` | See [EXPERIMENT_LOG.md](EXPERIMENT_LOG.md) |

## What the numbers stand for

One "test" often covers hundreds of cases:

- 300 random workloads for each of seven policies, and 300 with I/O for each of five, against independent schedulers;
- 500 reference strings for each of five replacement policies and 500 request sets for each of five disk algorithms, against independent versions;
- 400 random machines with every invariant checked after every event;
- 150 seeds for each exam generator;
- the full state space of the small concurrency programs.

## Browser checks

- One journey from first boot through terminal, labs, X-Ray and settings to a restored experiment.
- No horizontal overflow at eight sizes, from phone to 1920 × 1080.
- axe-core finds no serious or critical problem in any app.
- Keyboard only; reduced motion; backup and restore; files; save, replay, branch *and continue*.

## Found by the final review

| Problem | How it was found | Fix and regression test |
| --- | --- | --- |
| **Continuing a branch made from the past could stop the machine** ("time ran backwards"): the branch started with the clock of the live run | Random clicking through the interface. Every test had stopped right after branching | `Session.branch` uses the time of that moment. Three tests in `tests/scenarios/fuzz.test.ts` and `tests/integration/host.test.ts`, and the browser test now runs the branch |
| **MLFQ did not demote a burst that ended exactly on its allotment** | Comparing with an independent scheduler that has I/O | `CpuManager.leaveCpu`; `tests/algorithms/scheduling.test.ts`. Experiments were run again |
| A click on *Skip* before the machine was ready was ignored | One browser test failed once in three runs | The click is remembered (`src/desktop/Os.tsx`), with a browser test that fails without the fix. |
| **Keys pressed right after the desktop appeared were lost.** Keyboard shortcuts were attached 150 to 390 ms after the desktop became visible (CPU slowed down six times) | The journey test failed once here and once on `main`. The first time it was wrongly blamed on the test alone | Shortcuts and the first focus are set before the first paint (`src/desktop/Desktop.tsx`, `src/desktop/Launcher.tsx`, `src/apps/terminal/TerminalApp.tsx`). A browser test presses the key at the earliest possible moment: 5 of 5 failures before, passes after |
| **Demanding apps never opened on a slow computer.** With the CPU slowed down six times, Algorithm Battle stayed at "Loading" for as long as the machine ran; at twenty times Scheduler Lab did too | A component test failed once on a busy computer. More waiting time did not help, so the test was not to blame | Apps are loaded with an ordinary state update in place of `React.lazy`, whose low-priority rendering was restarted by every change of the machine (`src/desktop/deferred.tsx`). They now open in 1.3 s and 2.9 s there. The new browser test failed 3 of 3 times before |
| **A restored backup could be overwritten by the old page** in the moment before the reload; deleted data could come back the same way | A browser test failed on a slower CI machine after the merge | Writing is blocked from the restore until the reload (`src/storage/db.ts`). A test in `tests/integration/storage.test.ts`, and the browser test now holds the reload open for 2.5 s: 3 of 3 failures before, 6 of 6 passes after |
| Choosing the placeholder of an example menu raised an error (only possible by script) | Random clicking | Ignored now |

Afterwards, one-off checks that are not part of the repository: 1,768 random clicks and inputs over all 18 apps without an error, and 120,000 random actions on the kernel host without a violated invariant.

## Not tested

Windows, Firefox, Safari, real devices, screen readers, and any real deployment.
