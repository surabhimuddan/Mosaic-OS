# Final report

## 1. Overview

MOSAIC OS is a desktop in the browser with a simulated operating system underneath. Windows are bound to simulated processes, and every chart, counter and explanation comes from recorded events of one deterministic engine. It needs no server, account or key.

Status of the parts:

| Status | What |
| --- | --- |
| Implemented and tested | Everything in sections 3 to 7 |
| Partial, by design | Signals (suspend, resume and kill only); pipes and queues share one channel type; sockets are only described; live deadlock detection covers mutexes |
| Unavailable | See section 15 |
| Proposed | [docs/ROADMAP.md](docs/ROADMAP.md) |

## 2. Architecture

React windows send commands to a Web Worker. There a `Session` journals each command, passes it to the `Kernel` and keeps snapshots. The kernel is a discrete-event simulation: a heap of events, an integer clock and one plain state object. Views go back about 11 times per second. Labs and experiments run the same algorithms in isolated engines. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), reasons: [DECISIONS.md](DECISIONS.md).

About 30,000 lines of TypeScript, 9,000 of them kernel.

## 3. Kernel subsystems

Event queue, clock and seeded generator · processes, threads and PCBs · CPU scheduling on 1 to 4 cores · demand paging with TLB and swap · mutexes, semaphores and shared variables · deadlock detection and recovery · channels · virtual file system · disk with queue, seek model and interrupts, and a printer · system calls · metrics, event log with reasons, invariants, replay.

## 4. Algorithms

| Area | Algorithms |
| --- | --- |
| CPU | FCFS, SJF, SRTF, Round Robin, priority (non-preemptive, preemptive, aging), HRRN, multilevel queue, multilevel feedback queue |
| Page replacement | FIFO, LRU, LFU, Clock, Second Chance, Random; Optimal in the lab only |
| Contiguous memory | First, Best, Worst and Next Fit, compaction, buddy system; segmentation |
| Disk | FCFS, SSTF, SCAN, C-SCAN, LOOK, C-LOOK |
| Files | Contiguous, linked and indexed allocation |
| Synchronization | Peterson (and three broken protocols), mutex, semaphores, monitor, two readers–writers policies plus a fair one, four strategies for the philosophers |
| Deadlock | Banker's safety and request algorithms, detection with several instances, cycle search, recovery |

## 5. Desktop apps (18)

Guided Labs, Scheduler Lab, Memory Lab, Sync Lab, Deadlock Lab, Disk Lab, IPC & Threads Lab, Algorithm Battle, Kernel Inspector, Task Manager, System Monitor, Terminal, Files, Text Editor, Calculator, Exam Mode, Challenges, Settings.

## 6. Learning

20 guided labs · 14 kernel scenarios · 14 puzzles · exam generator with worked solutions (original problems, not official past questions) · [30-day course](docs/LEARN.md) · 35 coding exercises · 70 interview questions.

## 7. Advanced features

X-Ray mode · time travel and branches · saved runs with a checksum of the final state · search through all interleavings · "why did this happen?" for decisions · multicore · chart export · backup and restore · four themes.

## 8. Installation

```bash
npm install
```

## 9. Start

```bash
npm run dev
```

Production version:

```bash
npm run build
```

```bash
npm run preview
```

## 10. Tests

**379 of 379** unit, algorithm, integration, scenario and component tests, and **20 of 20** browser tests pass. The final review found and fixed two engine bugs, and later test runs exposed three timing bugs in the interface, also fixed. A second scan of the whole application fixed many smaller problems and several that could lose data. See [TEST_REPORT.md](TEST_REPORT.md).

## 11. Benchmarks

About 370,000 events per second for the bare engine and 250,000 with journal, snapshots and log; 7.5 ms for a jump in time; 52 to 60 frames per second in the browser. Measured in a container. See [EXPERIMENT_LOG.md](EXPERIMENT_LOG.md).

## 12. Observations from the experiments

- One long job ahead of nine short ones: 67.5 ms average waiting under FCFS, 15.2 under SRTF.
- A loop one page larger than memory makes LRU fail on *every* reference (200 of 200; Optimal 39).
- CPU use peaks at four processes (71.8%) and falls to 55.7% at twelve: thrashing.
- Belady's anomaly is rare: 0.14% of random strings under FIFO.
- SSTF moves the disk head least, but LOOK has the shorter longest wait.

## 13. Screenshots

[Desktop](docs/images/desktop.png) · [X-Ray](docs/images/xray.png) · [Scheduler Lab](docs/images/scheduler.png) · [Dining philosophers](docs/images/sync.png) · [Time travel](docs/images/time.png)

## 14. Simulation assumptions

Integer virtual milliseconds; decisions and interrupt handlers cost nothing; bursts are known in advance; one shared ready queue; one-level page tables; sequentially consistent memory; linear seeks. Full list: [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## 15. Known limitations

No real-time scheduling, copy-on-write, multilevel tables in the live machine, sockets, journaling or offline mode. Files may lie on other disk blocks after a reboot. Two tabs overwrite each other's saved state.

## 16. Unverified

Windows, Firefox, Safari, real phones and screen readers. The site is deployed on Vercel, but the tests ran against a local copy of the same build.

## 17. First five files to study

1. `src/kernel/core/types.ts`
2. `src/kernel/core/EventQueue.ts`
3. `src/kernel/core/Kernel.ts`
4. `src/kernel/scheduling/CpuManager.ts` with `src/kernel/scheduling/RoundRobin.ts`
5. `src/kernel/debugging/Session.ts`

## 18. First five experiments

1. Scheduler Lab: the same four processes with quantum 1, 3 and 20. When does Round Robin become FCFS?
2. Memory Lab: 1 2 3 4 1 2 5 1 2 3 4 5 under FIFO with 3 and then 4 frames.
3. Sync Lab: find the two correct schedules of the race condition by hand.
4. Terminal: `deadlock create`, look at X-Ray, then `deadlock recover`.
5. IPC & Threads Lab → *Thrashing*. Then `frames 10` on your own desktop.

## 19. Coding tasks to do yourself

From [docs/CHALLENGES.md](docs/CHALLENGES.md), in this order: 3 (terminal command `uptime`), 6 (fairness metric), 10 (lottery scheduling), 18 (priority inheritance), 30 (Earliest Deadline First). The last two are good stories for interviews.

## 20. Deployment readiness

The production build is static files and passes the browser tests. Instructions for Vercel and GitHub Pages: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Nothing has been deployed.

## 21. What needs you

1. Run it once on your Windows computer.
2. Decide whether and where to deploy it.
3. Try it on your phone and in a second browser.

## Definition of Done

Checked means: implemented, and covered by an executed test or browser check.

- [x] Application starts successfully
- [x] Production build succeeds
- [x] Virtual kernel initializes
- [x] Simulation engine runs independently
- [x] Event scheduling is deterministic
- [x] Process creation works
- [x] Process termination works
- [x] PCB inspection works
- [x] CPU scheduling algorithms work
- [x] Scheduling metrics are correct
- [x] Gantt charts reflect real execution
- [x] Context switching is represented
- [x] I/O blocking and wake-up work
- [x] Memory allocation works
- [x] Paging works
- [x] Page replacement works
- [x] TLB simulation works
- [x] Synchronization demonstrations work
- [x] Race conditions emerge from actual interleaving
- [x] Classical synchronization labs work
- [x] Deadlock detection works
- [x] Banker's algorithm works
- [x] Virtual file system works
- [x] Disk scheduling works
- [x] Virtual terminal works
- [x] Desktop applications work
- [x] X-Ray Mode displays actual events
- [x] Execution replay works
- [x] Algorithm comparison works
- [x] Examination practice works
- [x] Guided learning laboratories work
- [x] Persistence works
- [x] Automated experiments execute
- [x] Tests have been executed
- [x] Browser layouts have been checked where possible (Chromium, emulated sizes)
- [x] Documentation matches implementation (paths, links and scripts by test; text by reading)
- [x] No mandatory external services are required
- [x] No fabricated simulation metrics remain
