# MOSAIC OS

An operating system simulator that runs in your browser. It looks like a small desktop, but every window is a simulated process, and pressing **Alt + X** lifts the desktop so you can watch the CPU, the queues, the memory and the disk working underneath.

I made it for visual, hands-on learners who need to see something and play with it before it clicks (myself included).

![X-Ray mode](docs/images/xray.png)

There's no backend, no login and no API key. It's a teaching simulator, not a real kernel or a VM: it never touches the actual processes, memory or files on your computer. [LIMITATIONS](docs/LIMITATIONS.md) lists where it differs from a real OS.

## Running it

You need [Node.js](https://nodejs.org) 20.19 or newer.

```bash
npm install
```

```bash
npm run dev
```

Then open the URL it prints (usually `http://localhost:5173`).

## Things to try first

1. Open **Terminal**, run `spawn job --burst 400 --memory 6 --count 3` and then `ps`.
2. Press **Alt + X** and click the terminal window to see what the kernel just did for it.
3. Open **Sync Lab → Dining philosophers** and press *Run round robin*. Everyone grabs one fork and nobody ever eats.
4. In **Scheduler Lab**, change the quantum from 3 to 1, then to 20.
5. In **Kernel Inspector → Time travel**, drag the slider back and press *Branch from here*.

| | |
| --- | --- |
| ![Scheduler Lab](docs/images/scheduler.png) Scheduler Lab | ![Dining philosophers in deadlock](docs/images/sync.png) Dining philosophers, deadlocked |
| ![Time travel](docs/images/time.png) Time travel | ![Desktop with terminal](docs/images/desktop.png) Terminal |

## What's in it

- **CPU scheduling:** FCFS, SJF, SRTF, Round Robin, priority (preemptive, non-preemptive, aging), HRRN, multilevel queue and MLFQ, on 1 to 4 cores
- **Processes:** threads, fork/exec/wait, zombies, orphans, suspend and resume
- **Memory:** demand paging, TLB, swapping, 7 replacement policies, contiguous allocation, buddy system, segmentation
- **Sync:** race conditions, Peterson, mutexes, semaphores, monitors and the classic problems. It can also search *every* interleaving of the small ones
- **Deadlock:** resource graphs, Banker's algorithm, detection, recovery, prevention
- **Storage:** a virtual file system on a simulated disk, 3 allocation methods, 6 disk scheduling algorithms
- **IPC:** message channels and shared memory
- **For studying:** 20 guided labs, 14 scenarios, 14 puzzles, an exam generator with worked solutions and a [30-day course](docs/LEARN.md)

The charts and explanations come from the events the engine recorded, nothing is pre-drawn. Same seed + same commands = exactly the same run.

## Scripts

| | |
| --- | --- |
| `npm run dev` | dev server |
| `npm run build` | type check + production build into `dist/` |
| `npm run preview` | serve the production build |
| `npm test` | unit, integration and component tests |
| `npm run test:e2e` | browser tests (run `npx playwright install chromium` once before) |
| `npm run lint`, `npm run typecheck` | static checks |
| `npm run format` | prettier |
| `npm run experiments` | rerun all experiments and rewrite the results |
| `npm run benchmark`, `npm run benchmark:browser` | speed on your machine |

## How it works

```text
React windows ── commands ──▶ Web Worker: Session ▶ Kernel ▶ event queue
      ▲                                  │   (journal, snapshots, replay)
      └────────── views, 11 per second ──┘
```

The kernel in `src/kernel` is plain TypeScript with no React or browser code, so the desktop, the labs, the tests and the experiments all use the same engine. Its whole state is one object that only changes through recorded commands and events, and that's what makes replay and time travel work.

Built with TypeScript, React, Vite, Zustand and Dexie. Charts are plain SVG, and the wallpapers are drawn by code.

## Docs

- Code: [CODEBASE_TOUR](docs/CODEBASE_TOUR.md) (start here), [ARCHITECTURE](docs/ARCHITECTURE.md), [SIMULATION_ENGINE](docs/SIMULATION_ENGINE.md), [XRAY_MODE](docs/XRAY_MODE.md), [DECISIONS](docs/DECISIONS.md), [TESTING](docs/TESTING.md)
- Processes: [PROCESS_MANAGEMENT](docs/PROCESS_MANAGEMENT.md), [CPU_SCHEDULING](docs/CPU_SCHEDULING.md), [SYNCHRONIZATION](docs/SYNCHRONIZATION.md), [DEADLOCK](docs/DEADLOCK.md), [IPC](docs/IPC.md), [SYSTEM_CALLS](docs/SYSTEM_CALLS.md)
- Memory: [MEMORY_MANAGEMENT](docs/MEMORY_MANAGEMENT.md), [VIRTUAL_MEMORY](docs/VIRTUAL_MEMORY.md), [PAGE_REPLACEMENT](docs/PAGE_REPLACEMENT.md)
- Storage: [FILE_SYSTEM](docs/FILE_SYSTEM.md), [DISK_SCHEDULING](docs/DISK_SCHEDULING.md)
- Studying: [LEARN](docs/LEARN.md), [CHALLENGES](docs/CHALLENGES.md), [INTERVIEW_PREP](docs/INTERVIEW_PREP.md)
- Numbers: [EXPERIMENT_RESULTS](docs/EXPERIMENT_RESULTS.md), [BENCHMARKS](docs/BENCHMARKS.md)
- Other: [DEPLOYMENT](docs/DEPLOYMENT.md), [LIMITATIONS](docs/LIMITATIONS.md), [ROADMAP](docs/ROADMAP.md)

## Shortcuts

| | |
| --- | --- |
| `Ctrl + Space` | launcher |
| `Alt + X` | X-Ray |
| `Alt + P` | run / pause the machine |
| `Alt + S`, `Alt + I` | next event, next instruction |
| `Alt + T` | terminal |
| ``Alt + ` `` | next window |
| `Alt + M`, `Alt + W` | minimise, close |
| `Alt + arrows` | move the window (add `Shift` to resize) |

## Licence

All rights reserved, see [LICENSE](LICENSE). The libraries and fonts keep their own licences, every build lists them in `third-party-licenses.md`.
