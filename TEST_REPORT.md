# Test report

Run on 2026-12-26 in a Linux container: Node 22.24, Chromium through Playwright 1.66, Vitest 5.1. Only commands that were really executed are listed.

## Final run

| Command | Result |
| --- | --- |
| `npm run lint` | No errors, no warnings |
| `npm run typecheck` | No errors |
| `npm test` | 19 files, **379 tests passed**, 0 failed, 0 skipped |
| `npm run build` | Passes. Main script 619 KB (197 KB compressed), kernel worker 177 KB; apps load on demand |
| `npm run test:e2e` | **20 of 20 passed**, twice in a row, against the production build, under the security headers of the deployed site |
| `npm run experiments:smoke` | All 15 experiments completed. The full run (34,975 measurements) is from 2026-12-25 and was not repeated |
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
| **The start screen flashed by.** With animations turned off in the operating system it was visible for 0.07 seconds, on later visits for 0.6 | Reported by the creator, then measured in the browser | It stays for 3 seconds at every visit, and *Skip* still ends it (`src/desktop/Os.tsx`). A browser test measures it with and without animations |
| A click on *Skip* before the machine was ready was ignored | One browser test failed once in three runs | The click is remembered (`src/desktop/Os.tsx`), with a browser test that fails without the fix. |
| **Keys pressed right after the desktop appeared were lost.** Keyboard shortcuts were attached 150 to 390 ms after the desktop became visible (CPU slowed down six times) | The journey test failed once here and once on `main`. The first time it was wrongly blamed on the test alone | Shortcuts and the first focus are set before the first paint (`src/desktop/Desktop.tsx`, `src/desktop/Launcher.tsx`, `src/apps/terminal/TerminalApp.tsx`). A browser test presses the key at the earliest possible moment: 5 of 5 failures before, passes after |
| **Demanding apps never opened on a slow computer.** With the CPU slowed down six times, Algorithm Battle stayed at "Loading" for as long as the machine ran; at twenty times Scheduler Lab did too | A component test failed once on a busy computer. More waiting time did not help, so the test was not to blame | Apps are loaded with an ordinary state update in place of `React.lazy`, whose low-priority rendering was restarted by every change of the machine (`src/desktop/deferred.tsx`). They now open in 1.3 s and 2.9 s there. The new browser test failed 3 of 3 times before |
| **A restored backup could be overwritten by the old page** in the moment before the reload; deleted data could come back the same way | A browser test failed on a slower CI machine after the merge | Writing is blocked from the restore until the reload (`src/storage/db.ts`). A test in `tests/integration/storage.test.ts`, and the browser test now holds the reload open for 2.5 s: 3 of 3 failures before, 6 of 6 passes after |
| Choosing the placeholder of an example menu raised an error (only possible by script) | Random clicking | Ignored now |

## Found by the second scan

Every part was read again and attacked with random input, damaged data and random clicks. The main problems, all fixed:

| Area | Problems |
| --- | --- |
| Your data | A damaged stored file, a bad setting or a full disk could lose files or stop the start. Rebooting with an open editor could overwrite its text. The disk accepted more files than could be loaded again. The read-only flag was lost at reboot and did not protect files inside a deleted folder. Runs were saved that could not be read again |
| Windows | After many clicks windows covered the launcher (540 of 1,085 measured points were hidden, now 0). Windows stayed small after the browser window grew again. Dragging the top edge past the screen moved the bottom edge |
| X-Ray | Slow clicks on a process were often lost, because the picture changed between press and release |
| Labs | Switching the strategy after freeing a block could crash the Memory Lab. Extreme inputs could freeze the Scheduler Lab. A removed process kept its resources in the banker's algorithm. Impossible requests were accepted in the resource graph |
| Everyday apps | Typing a digit after "=" continued the old number. The shell could redirect only `echo`, and `mv` could not move into a folder. Errors were shown as raw JSON in several places |
| Small screens | Labels were cut in the memory pictures, and the search field of the Kernel Inspector shrank to 18 pixels |

Regression tests: `tests/unit/scan.test.ts` and additions in `tests/integration`, `tests/ui` and `tests/e2e/system.spec.ts`. Run against the version before the fixes, 19 of the 30 tests in `scan.test.ts` and `tests/ui/desktop.test.tsx` fail (two of them because the tested function did not exist yet), and so do the three new browser tests.

One-off checks on the fixed version, not part of the repository: 14,400 random shell commands, 27,500 generated exam problems, 30,000 calculator expressions, 91 views at six window sizes and in four themes, and one minute at the highest speed with a constant stream of new processes (about 64 frames per second, no memory growth, no errors).

Known and accepted: storing a file takes 20 to 540 ms, so a reload within that moment can lose the last change.

## After the first review

One-off checks that are not part of the repository: 1,768 random clicks and inputs over all 18 apps without an error, and 120,000 random actions on the kernel host without a violated invariant.

## Not tested

Windows, Firefox, Safari, real devices, screen readers, and any real deployment.
