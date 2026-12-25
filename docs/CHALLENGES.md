# Coding challenges

35 exercises that extend the simulator. None of them has a solution here on purpose: hints point at the difficulty, and the tests you write tell you when you are done.

**How to work:** write the test first and see it fail. Keep `npm test`, `npm run lint` and `npm run typecheck` green. Commit in small steps on your own branch. Afterwards write down one decision you made and what you rejected; that is interview material.

These are independent coding tasks. The in-game puzzles in the Challenges app are something else.

## Beginner

An hour or an evening each. They teach you where things are.

### 1. A new wallpaper palette

**Problem.** Add a fifth theme with its own generated wallpaper, for example a rainy evening.

**Concepts.** Data-driven design, colour contrast.

**Source files.** `src/desktop/scene.ts`, `src/storage/schemas.ts`, `src/styles/base.css`, `src/apps/settings/SettingsApp.tsx`

**Expected behaviour.** The theme appears in Settings, survives a reload, and colours every app.

**Edge cases.** A stored preference with a theme name that no longer exists; charts and process colours on the new background.

**Acceptance criteria.** Choosing it changes wallpaper and interface at once. Text reaches a contrast of 4.5 : 1.

**Suggested tests.** Parse the preferences schema with the new name and with an unknown one. Add the theme to the accessibility sweep in `tests/e2e/system.spec.ts`.

**Hints.** Start by copying an existing palette and changing one colour at a time. Find every place TypeScript complains after you extend the type.

### 2. A new virtual application: Stopwatch

**Problem.** Build a small app that measures virtual time between two clicks.

**Concepts.** Window""“process binding, virtual versus real time.

**Source files.** `src/desktop/registry.tsx`, `src/apps/calculator/CalculatorApp.tsx`, `src/desktop/PixelIcon.tsx`, `src/desktop/controller.ts`

**Expected behaviour.** The app opens from the launcher, has a PID in Task Manager, and shows elapsed virtual ms.

**Edge cases.** The simulation is paused; the process is killed while the watch runs; two windows are open.

**Acceptance criteria.** Closing the window ends the process, and killing the process closes the window. The value agrees with the clock in the taskbar.

**Suggested tests.** A component test in `tests/ui/desktop.test.tsx`: open, start, stop, read the result.

**Hints.** `act` charges work to your process. The current time is in the view, not in `Date`.

### 3. Terminal command: uptime

**Problem.** Add `uptime`, printing virtual time, number of live processes and the share of time the CPU was busy.

**Concepts.** Command interpreters, metrics.

**Source files.** `src/kernel/shell/Shell.ts`, `src/kernel/debugging/View.ts`, `src/kernel/metrics/MetricsCollector.ts`

**Expected behaviour.** `uptime` prints one line, and `help uptime` explains it.

**Edge cases.** At time 0 there is nothing to divide by; several cores.

**Acceptance criteria.** Listed under System by `help`. Unknown options give an error, not a crash.

**Suggested tests.** Unit test with `Shell` on a fresh `Session`, and on one that has run.

**Hints.** Look at how `free` gets its numbers. Do not recompute utilisation yourself.

### 4. Terminal command: tree

**Problem.** Print the directory tree with indentation.

**Concepts.** Recursion, inodes and directory entries.

**Source files.** `src/kernel/shell/Shell.ts`, `src/kernel/filesystem/VirtualFileSystem.ts`

**Expected behaviour.** `tree [path]` lists directories before files, with a summary of counts.

**Edge cases.** Empty directory; a path that is a file; deep nesting; names with spaces.

**Acceptance criteria.** Works from any working directory and agrees with `ls`.

**Suggested tests.** Build a small tree, compare the exact output.

**Hints.** `VirtualFileSystem.list` already sorts. Pass the depth as a parameter.

### 5. A new PCB field: last CPU

**Problem.** Record on which CPU each thread last ran, and show it in Task Manager.

**Concepts.** Process control block, state versus view.

**Source files.** `src/kernel/core/types.ts`, `src/kernel/process/ProcessManager.ts`, `src/kernel/scheduling/CpuManager.ts`, `src/kernel/debugging/View.ts`, `src/apps/tasks/TaskManagerApp.tsx`

**Expected behaviour.** The column shows 0""“3, or a dash before the first dispatch.

**Edge cases.** Never dispatched; restoring a run that was saved before the field existed.

**Acceptance criteria.** The value matches the lane in the Gantt chart. Replays still have equal fingerprints.

**Suggested tests.** Two-core kernel test that compares the field with recorded Gantt segments.

**Hints.** Initialise it where the thread is created, set it where the thread is dispatched. Ask yourself why it belongs to the thread and not to the process.

### 6. A new scheduling metric: fairness

**Problem.** Add Jain's fairness index over the slowdown of each finished process.

**Concepts.** Fairness, slowdown = turnaround / CPU time.

**Source files.** `src/kernel/metrics/MetricsCollector.ts`, `src/apps/scheduler/SchedulerApp.tsx`

**Expected behaviour.** A value from 1/n to 1 next to the other averages.

**Edge cases.** No finished process; one process; processes with zero CPU time.

**Acceptance criteria.** 1.0 when all slowdowns are equal. Round Robin scores higher than FCFS on the convoy example.

**Suggested tests.** Hand-compute one case with three processes, and test the bounds on random runs.

**Hints.** J = (Î£x)Â² / (n Â· Î£xÂ²). Decide first what to return when nothing has finished.

### 7. A new chart: ready-queue length

**Problem.** Plot the length of the ready queue over time in System Monitor.

**Concepts.** Sampling, Little's law.

**Source files.** `src/kernel/metrics/Timeline.ts`, `src/kernel/core/Kernel.ts`, `src/ui/charts.tsx`, `src/apps/monitor/MonitorApp.tsx`

**Expected behaviour.** A line that rises when processes are spawned faster than they finish.

**Edge cases.** Sampling off; a window of time with no samples; time travel.

**Acceptance criteria.** Hovering shows the exact value and time. There is a text alternative.

**Suggested tests.** A kernel test that the sample equals the queue length at that instant.

**Hints.** Check whether the sample already contains what you need before adding a field.

### 8. A new exam question type

**Problem.** Add a topic: compute the number of page faults for Optimal and the difference to LRU.

**Concepts.** Generators, seeded randomness, answer checking.

**Source files.** `src/features/exam/problems.ts`, `src/features/exam/notes.ts`, `src/kernel/memory/PageReplacement.ts`, `tests/unit/education.test.ts`

**Expected behaviour.** Each seed gives a new problem with a worked solution.

**Edge cases.** Strings where the two policies tie; very short strings.

**Acceptance criteria.** Answers come from the engine, never from a typed constant.

**Suggested tests.** The existing test runs all topics over many seeds; make sure it includes yours.

**Hints.** Generate, solve, and reject boring instances in a loop with a limit.

### 9. A new challenge puzzle

**Problem.** Design a puzzle whose goal is to finish all jobs with at most a given number of context switches.

**Concepts.** Goals that can be verified by simulation.

**Source files.** `src/features/challenges/challenges.ts`, `src/apps/challenges/ChallengesApp.tsx`, `tests/unit/education.test.ts`

**Expected behaviour.** The player chooses policy and quantum, and gets three stars for the best result.

**Edge cases.** A solution that is better than yours; quantum larger than every burst.

**Acceptance criteria.** A stored solution reaches three stars, and the initial setting does not win.

**Suggested tests.** The challenge test tries the known solution for each puzzle.

**Hints.** Find the optimum by trying all combinations in a script first.

## Intermediate

A few evenings. You change behaviour, not only appearance.

### 10. Lottery scheduling

**Problem.** Each process holds tickets in proportion to its priority; every quantum a ticket is drawn.

**Concepts.** Proportional share, seeded randomness.

**Source files.** `src/kernel/scheduling/Scheduler.ts`, `src/kernel/scheduling/RoundRobin.ts`, `src/kernel/scheduling/index.ts`, `src/kernel/core/SystemConfig.ts`, `src/kernel/core/RandomGenerator.ts`

**Expected behaviour.** Over a long run CPU shares approach ticket shares.

**Edge cases.** One process; equal tickets; replay after seeking.

**Acceptance criteria.** Shares within 5% over 10,000 quanta. The same seed gives the same Gantt chart.

**Suggested tests.** Share test, and a replay fingerprint test.

**Hints.** `key` must be a pure function, and it is called many times per decision. Where should the draw happen so that replay stays exact?

### 11. Smooth aging

**Problem.** Make a variant of aging where the improvement is proportional to waiting time instead of stepwise.

**Concepts.** Starvation, tuning.

**Source files.** `src/kernel/scheduling/Priority.ts`, `src/kernel/scheduling/CpuManager.ts`, `tests/algorithms/scheduling.test.ts`

**Expected behaviour.** Low priorities wait less than with static priority; fewer sudden jumps.

**Edge cases.** Two processes that overtake each other repeatedly; a very small interval.

**Acceptance criteria.** A bounded worst-case wait on the starvation workload, and not more preemptions than with stepwise aging.

**Suggested tests.** Reuse the existing aging test, then compare preemption counts.

**Hints.** Continuous values can cross between two events. When does your scheduler look again?

### 12. SJF with predicted bursts

**Problem.** Replace the exact burst by an exponential average of past bursts.

**Concepts.** Prediction, Ï„ = Î±t + (1 "ˆ’ Î±)Ï„.

**Source files.** `src/kernel/scheduling/SJF.ts`, `src/kernel/scheduling/CpuManager.ts`, `src/kernel/core/types.ts`, `src/kernel/scheduling/CpuLab.ts`

**Expected behaviour.** Good on regular processes, worse than exact SJF on erratic ones.

**Edge cases.** First burst without history; Î± = 0 and Î± = 1.

**Acceptance criteria.** With constant bursts, the same schedule as SJF after the first round.

**Suggested tests.** Hand-solved series of predictions; comparison with exact SJF on 100 seeds.

**Hints.** Store the prediction in the thread. Show it in `describe`, so that the explanation panel stays honest.

### 13. NRU replacement

**Problem.** Implement Not Recently Used with four classes from the reference and dirty bits.

**Concepts.** Approximating LRU, cost of dirty pages.

**Source files.** `src/kernel/memory/ReplacementPolicy.ts`, `src/kernel/core/SystemConfig.ts`, `src/kernel/memory/PageReplacement.ts`, `tests/algorithms/memory.test.ts`

**Expected behaviour.** Prefers clean, unreferenced pages.

**Edge cases.** All pages in one class; when are reference bits cleared?

**Acceptance criteria.** Fewer dirty evictions than FIFO on a write-heavy string.

**Suggested tests.** A hand-solved string with writes; a property test that the victim is in the lowest non-empty class.

**Hints.** `FrameMeta` lacks one bit you need. Extending it affects both the lab and the live kernel; the compiler shows you where.

### 14. Allocation strategy: segregated fits

**Problem.** Keep separate free lists per size class and allocate from the matching one.

**Concepts.** Allocator design, fragmentation trade-offs.

**Source files.** `src/kernel/memory/ContiguousAllocation.ts`, `src/apps/memory/Allocation.tsx`, `src/features/experiments/experiments.ts`

**Expected behaviour.** Fast allocation, some internal waste.

**Edge cases.** No block in the class but a larger one exists; merging on release.

**Acceptance criteria.** Blocks still tile memory exactly. It takes part in experiment C1.

**Suggested tests.** Add it to the existing tiling property test.

**Hints.** First write down the invariants of your free lists, then the code.

### 15. A virtual device: a network card

**Problem.** Add a device that receives packets at random intervals and wakes a waiting process.

**Concepts.** Interrupts, asynchronous input, buffering.

**Source files.** `src/kernel/io/IOManager.ts`, `src/kernel/core/types.ts`, `src/kernel/core/Interpreter.ts`, `src/kernel/core/EventTypes.ts`, `src/kernel/core/Workloads.ts`

**Expected behaviour.** A process blocks until a packet arrives; packets that arrive early wait in a buffer.

**Edge cases.** Buffer full; process killed while waiting; no process listening.

**Acceptance criteria.** Same seed, same arrival times. The device alone does not keep a finished machine running.

**Suggested tests.** Integration test for early and late packets; extend the fuzz program.

**Hints.** Look at background events. Compare `pendingInput` for the case where data arrives before the reader.

### 16. Sync scenario: the sleeping barber

**Problem.** Add the barber problem to the Sync Lab with a correct and a broken variant.

**Concepts.** Semaphores, bounded waiting room.

**Source files.** `src/kernel/synchronization/Problems.ts`, `src/apps/sync/SyncLab.tsx`, `src/apps/sync/visuals.tsx`, `tests/algorithms/concurrency.test.ts`

**Expected behaviour.** Customers leave when all chairs are taken; the barber sleeps when there is nobody.

**Edge cases.** Zero chairs; two customers arriving together.

**Acceptance criteria.** `explore` finds no violation in the correct version and finds one in the broken one.

**Suggested tests.** Exhaustive test for 1 barber, 3 customers, 1 chair.

**Hints.** Write the invariant before the programs: how many customers may be in the shop?

### 17. A better process tree

**Problem.** Show collapsed subtrees, zombie markers and total CPU time per subtree in Task Manager.

**Concepts.** Tree aggregation, orphans.

**Source files.** `src/apps/tasks/TaskManagerApp.tsx`, `src/kernel/debugging/View.ts`

**Expected behaviour.** Collapsing hides children and shows their sum.

**Edge cases.** Orphans adopted by init; a parent that was reaped; selection inside a collapsed branch.

**Acceptance criteria.** Keyboard operable; the sum equals the sum of the rows.

**Suggested tests.** Component test with the `fork-tree` scenario.

**Hints.** Compute the aggregate from the leaves up in one pass.

### 18. Priority inheritance

**Problem.** Let a lock owner inherit the priority of its most important waiter.

**Concepts.** Priority inversion.

**Source files.** `src/kernel/synchronization/SynchronizationManager.ts`, `src/kernel/scheduling/CpuManager.ts`, `src/kernel/core/types.ts`

**Expected behaviour.** A medium-priority process no longer delays a high-priority one indirectly.

**Edge cases.** Several locks held; a chain of owners; a waiter that is killed.

**Acceptance criteria.** A three-process scenario shows the inversion without the option and its absence with it.

**Suggested tests.** Scenario test for the order of completion; fuzz with the option switched on at random.

**Hints.** Keep base and effective priority apart, and recompute on every acquire, release and exit.

### 19. Deadlock detection for semaphores used as locks

**Problem.** Detect cycles when binary semaphores are used like mutexes.

**Concepts.** Ownership, false positives.

**Source files.** `src/kernel/synchronization/SynchronizationManager.ts`, `src/kernel/deadlock/WaitForGraph.ts`

**Expected behaviour.** The two-lock scenario written with semaphores is reported.

**Edge cases.** A semaphore signalled by a different thread than the one that waited.

**Acceptance criteria.** No report in the producer""“consumer scenario, ever.

**Suggested tests.** Both positive and negative scenarios.

**Hints.** Who is the owner of a semaphore? Decide which programs your rule covers, and document it.

### 20. Local page replacement

**Problem.** Give each process a fixed number of frames and choose victims only among its own.

**Concepts.** Global versus local replacement, isolation.

**Source files.** `src/kernel/memory/MemoryManager.ts`, `src/kernel/core/SystemConfig.ts`, `src/kernel/debugging/Invariants.ts`

**Expected behaviour.** A thrashing process no longer slows its neighbours.

**Edge cases.** More processes than frames; a quota of one; resizing memory.

**Acceptance criteria.** The fault count of a well-behaved process does not change when a greedy one starts.

**Suggested tests.** Compare fault counts alone and together; add an invariant for the quota.

**Hints.** Filter the candidates. Then think about the case where the filter leaves none.

### 21. Disk scheduler: deadline

**Problem.** Serve like C-LOOK, but a request that has waited too long goes first.

**Concepts.** Bounded latency.

**Source files.** `src/kernel/io/DiskScheduler.ts`, `src/kernel/io/IOManager.ts`, `tests/algorithms/deadlock-disk-files.test.ts`

**Expected behaviour.** Slightly more travel, a much smaller longest wait.

**Edge cases.** Several expired requests; a deadline of zero.

**Acceptance criteria.** The longest wait is bounded in experiment E1.

**Suggested tests.** Hand-solved case with one expired request; a property that all are served once.

**Hints.** `pickNext` sees only cylinders today. What else must it know, and who can tell it?

### 22. File descriptors with a seek position

**Problem.** Add `SEEK`, and make reads and writes start at the current offset.

**Concepts.** Open-file table, partial I/O.

**Source files.** `src/kernel/filesystem/FileManager.ts`, `src/kernel/core/types.ts`, `src/kernel/core/Interpreter.ts`, `src/kernel/filesystem/BlockAllocator.ts`

**Expected behaviour.** Reading 100 bytes at offset 300 touches only the blocks needed.

**Edge cases.** Beyond the end; offset exactly on a block border; the file is truncated by another process.

**Acceptance criteria.** Block counts agree with `directAccessBlocks` for each allocation method.

**Suggested tests.** Table-driven test over offsets and lengths.

**Hints.** First block = "ŒŠoffset / size"Œ‹, last = "ŒŠ(offset + length "ˆ’ 1) / size"Œ‹.

### 23. Signals with handlers

**Problem.** Let a program register a handler that runs when a signal arrives.

**Concepts.** Asynchronous events, saved context.

**Source files.** `src/kernel/process/ProcessManager.ts`, `src/kernel/core/Interpreter.ts`, `src/kernel/core/Commands.ts`

**Expected behaviour.** The handler runs, then the program continues where it was.

**Edge cases.** The process is blocked; a signal during the handler; KILL cannot be handled.

**Acceptance criteria.** The interrupted instruction resumes with its remaining time unchanged.

**Suggested tests.** Deliver during a burst, during I/O and during suspension.

**Hints.** Programs may be replaced but not edited in place. What must be saved to come back?

## Advanced

A weekend or more. Each touches an invariant of the kernel; read [SIMULATION_ENGINE.md](SIMULATION_ENGINE.md) first.

### 24. Per-CPU ready queues with load balancing

**Problem.** Give each core its own queue; idle cores steal work.

**Concepts.** Affinity, contention, migration cost.

**Source files.** `src/kernel/scheduling/CpuManager.ts`, `src/kernel/core/types.ts`, `src/kernel/debugging/Invariants.ts`, `src/kernel/core/SystemConfig.ts`

**Expected behaviour.** Threads mostly stay on one core; no core idles while another has waiting threads.

**Edge cases.** Four cores, one thread; all work arrives on core 0.

**Acceptance criteria.** Utilisation within 2% of the shared queue; fewer migrations.

**Suggested tests.** New invariant: a ready thread is in exactly one queue. Fuzz with 1 to 4 cores.

**Hints.** The current invariant about the ready queue will fail first. Let it guide you.

### 25. Working-set memory model

**Problem.** Admit a process only if the working sets of all active processes fit.

**Concepts.** Denning's working set, thrashing control.

**Source files.** `src/kernel/memory/MemoryManager.ts`, `src/kernel/memory/PageReplacement.ts`, `src/kernel/process/ProcessManager.ts`, `src/features/experiments/experiments.ts`

**Expected behaviour.** Under pressure some processes are suspended and the rest run well.

**Edge cases.** A single process whose set exceeds memory; choosing Î”.

**Acceptance criteria.** In experiment F4, CPU use at 12 processes stays close to its peak.

**Suggested tests.** Property: the sum of admitted working sets never exceeds the frames.

**Hints.** You need the last use of each page per process. Is virtual time or CPU time the right clock?

### 26. Copy-on-write fork

**Problem.** Share frames between parent and child until one of them writes.

**Concepts.** Reference counts, protection faults.

**Source files.** `src/kernel/memory/MemoryManager.ts`, `src/kernel/core/types.ts`, `src/kernel/core/Interpreter.ts`, `src/kernel/debugging/Invariants.ts`

**Expected behaviour.** Forking is cheap; only written pages are copied.

**Edge cases.** Fork of a fork; the last sharer writes; eviction of a shared frame.

**Acceptance criteria.** `fork-tree` uses far fewer frames. No frame leaks after all processes end.

**Suggested tests.** Replace the invariant """one owner per frame""" by one about reference counts, then fuzz.

**Hints.** A frame needs a set of (pid, page) pairs instead of one. Start with the data structure and make old tests pass first.

### 27. Multilevel page tables

**Problem.** Use a two-level table in the live machine and count the memory accesses of each walk.

**Concepts.** Table size versus walk cost.

**Source files.** `src/kernel/memory/MemoryManager.ts`, `src/kernel/memory/AddressTranslation.ts`, `src/apps/memory/Translation.tsx`

**Expected behaviour.** Sparse address spaces need fewer table entries.

**Edge cases.** Address at the end of a directory; growing across a border.

**Acceptance criteria.** Measured average access time equals the formula with levels = 2.

**Suggested tests.** Compare translations with the one-level table on random addresses.

**Hints.** Split the page number into two indices with bit operations, and draw it on paper first.

### 28. Journaled file system

**Problem.** Log changes before applying them, and recover after a crash at any point.

**Concepts.** Write-ahead logging, idempotence.

**Source files.** `src/kernel/filesystem/VirtualFileSystem.ts`, `src/kernel/filesystem/FileManager.ts`, `src/kernel/filesystem/BlockAllocator.ts`

**Expected behaviour.** After a simulated power cut the file system is consistent: old or new contents, never a mixture.

**Edge cases.** Crash while writing the journal; crash during recovery; journal full.

**Acceptance criteria.** For every event at which you cut the power, recovery satisfies the disk invariants.

**Suggested tests.** Loop over all crash points of a scenario. `Session` makes that easy.

**Hints.** Decide what commits a transaction. Recovery must be safe to run twice.

### 29. Real-time scheduling laboratory

**Problem.** Add periodic tasks with period, execution time and deadline, and a lab that shows misses.

**Concepts.** Hard deadlines, hyperperiod.

**Source files.** `src/kernel/scheduling/CpuLab.ts`, `src/kernel/core/Commands.ts`, `src/kernel/core/types.ts`, `src/kernel/metrics/MetricsCollector.ts`, `src/apps/scheduler/SchedulerApp.tsx`

**Expected behaviour.** The Gantt chart marks releases, deadlines and misses.

**Edge cases.** Execution time longer than the period; tasks released together.

**Acceptance criteria.** Works with the existing policies before any real-time policy exists.

**Suggested tests.** A hand-drawn schedule over one hyperperiod.

**Hints.** Generate the arrivals up to the least common multiple of the periods.

### 30. Earliest Deadline First

**Problem.** Implement EDF on top of the previous exercise.

**Concepts.** Dynamic priorities, optimality on one CPU.

**Source files.** `src/kernel/scheduling/Scheduler.ts`, `src/kernel/scheduling/index.ts`, `src/kernel/core/SystemConfig.ts`

**Expected behaviour.** No misses while Î£ Cáµ¢/Táµ¢ "‰¤ 1.

**Edge cases.** Equal deadlines; utilisation exactly 1; overload.

**Acceptance criteria.** For 200 random task sets with utilisation up to 1, zero misses at zero switch cost.

**Suggested tests.** Property test on the bound, and one overload case that must miss.

**Hints.** The key is one number. The hard part is a tie rule that avoids useless preemptions.

### 31. Rate Monotonic Scheduling

**Problem.** Implement RMS and compare it with EDF.

**Concepts.** Static priorities, the bound n(2^(1/n) "ˆ’ 1).

**Source files.** `src/kernel/scheduling/Priority.ts`, `src/kernel/scheduling/index.ts`

**Expected behaviour.** Safe below the bound; may miss between the bound and 1.

**Edge cases.** Harmonic periods, which reach utilisation 1.

**Acceptance criteria.** A task set where EDF succeeds and RMS misses.

**Suggested tests.** Property below the bound; the counterexample as a golden case.

**Hints.** Shorter period, higher priority. You already have a preemptive priority policy.

### 32. Checkpoint compression

**Problem.** Store snapshots as differences to the previous one.

**Concepts.** Delta encoding, seek cost.

**Source files.** `src/kernel/debugging/Session.ts`, `benchmarks/run.ts`

**Expected behaviour.** Less memory per snapshot at a small cost in seek time.

**Edge cases.** The base snapshot is thinned out; maps with deleted keys.

**Acceptance criteria.** Memory per snapshot falls by half or more in the benchmark, and all time-travel tests pass unchanged.

**Suggested tests.** Existing `stateAt` fuzz test; measure before and after.

**Hints.** Measure first. Which part of the state dominates now that programs are shared?

### 33. Process dependency scheduler

**Problem.** Let a process declare others that must finish first, and schedule by critical path.

**Concepts.** Directed acyclic graphs, topological order.

**Source files.** `src/kernel/core/Commands.ts`, `src/kernel/process/ProcessManager.ts`, `src/kernel/scheduling/Scheduler.ts`, `src/kernel/deadlock/WaitForGraph.ts`

**Expected behaviour.** A process stays NEW until its predecessors end.

**Edge cases.** A cycle of dependencies; a predecessor that is killed; one that does not exist.

**Acceptance criteria.** A cyclic declaration is rejected with a useful message. Critical-path order is not slower than FCFS on two cores.

**Suggested tests.** Diamond-shaped graph, solved by hand.

**Hints.** You already have a cycle finder. The rank of a node is its burst plus the largest rank of its successors.

### 34. Buddy allocator inside the live machine

**Problem.** Allocate frames for large requests as contiguous power-of-two runs.

**Concepts.** Physical contiguity, compaction.

**Source files.** `src/kernel/memory/BuddyAllocator.ts`, `src/kernel/memory/MemoryManager.ts`

**Expected behaviour.** `ALLOCATE` with a contiguity flag gets neighbouring frames, or evicts until it does.

**Edge cases.** No run free although enough frames are; pinned frames in the way.

**Acceptance criteria.** Frames of one request are contiguous, and existing demand paging is unaffected.

**Suggested tests.** Invariant for contiguity; fuzz with mixed requests.

**Hints.** Evicting to build a run needs a choice of *which* run. What is the cheapest one?

### 35. Condition variables in the live kernel

**Problem.** Add monitors with wait, signal and broadcast to the live machine.

**Concepts.** Mesa semantics, atomic release and sleep.

**Source files.** `src/kernel/synchronization/SynchronizationManager.ts`, `src/kernel/synchronization/ConcurrencyVM.ts`, `src/kernel/core/Interpreter.ts`

**Expected behaviour.** A waiter releases the lock and sleeps in one step, and owns the lock again when it continues.

**Edge cases.** Signal with no waiter; waiter killed; broadcast to many.

**Acceptance criteria.** A producer""“consumer scenario with monitors runs without a lost wake-up.

**Suggested tests.** Same scenario as in the VM, compared by outcome.

**Hints.** The VM already has the semantics; reuse the reasoning, not the code. Programs have no loops, so how will you re-check the condition?
