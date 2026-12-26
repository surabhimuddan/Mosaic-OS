# MOSAIC OS

Namaste peeps! This is basically an operating system simulator that runs right in your browser.

It looks like a small desktop, but every window you open is a simulated process. Press **Alt + X** and the whole desktop lifts up, so you can actually see the CPU, the queues, the memory and the disk working underneath it.

I made this for all the visual, hands-on learners out there, the ones who need to see it and build it to truly get it. (Myself included. That's why this exists.)

![X-Ray mode](docs/images/xray.png)

## Why "MOSAIC"?

Because that's what an operating system really is. Scheduling, memory, storage, synchronization and IPC are all separate tiles, and on its own each one doesn't tell you much. It's only when they lock together that you see the full picture.

Most of us learn them one chapter at a time and never get to see that part. Here you can lift the desktop and watch every tile working together.

## Before you start

It's completely free. No login, no API key, no server, everything runs in your browser.

It's also a simulator, not a real kernel or a virtual machine. It never touches the actual processes, memory or files on your computer, so go ahead and break things.

Not sure where to begin? [This video](https://youtu.be/moZnEx3_chA) walks you through everything. Check the description for the timestamps.

## Running it

You'll need [Node.js](https://nodejs.org) 20.19 or newer. Then it's just two commands:

```bash
npm install
```

```bash
npm run dev
```

Open the link it prints (usually `http://localhost:5173`) and you're in.

## Try these first

1. Open **Terminal**, run `spawn job --burst 400 --memory 6 --count 3` and then `ps`.
2. Press **Alt + X** and click the terminal window to see everything the kernel just did for it.
3. Open **Sync Lab → Dining philosophers** and press *Run round robin*. Everyone grabs one fork, and nobody ever gets to eat.
4. Open **Scheduler Lab** and change the quantum from 3 to 1, then to 20. See what happens to the waiting time.
5. Open **Kernel Inspector → Time travel**, drag the slider back and press *Branch from here*. Yes, you can go back in time.

| | |
| --- | --- |
| ![Scheduler Lab](docs/images/scheduler.png) Scheduler Lab | ![Dining philosophers in deadlock](docs/images/sync.png) Dining philosophers, deadlocked |
| ![Time travel](docs/images/time.png) Time travel | ![Desktop with terminal](docs/images/desktop.png) Terminal |

## What's inside

- **CPU scheduling:** FCFS, SJF, SRTF, Round Robin, priority (preemptive, non-preemptive, aging), HRRN, multilevel queue and MLFQ, on 1 to 4 cores
- **Processes:** threads, fork/exec/wait, zombies, orphans, suspend and resume
- **Memory:** demand paging, TLB, swapping, 7 replacement policies, contiguous allocation, buddy system, segmentation
- **Sync:** race conditions, Peterson, mutexes, semaphores, monitors and the classic problems. It can also search *every* interleaving of the small ones
- **Deadlock:** resource graphs, Banker's algorithm, detection, recovery, prevention
- **Storage:** a virtual file system on a simulated disk, 3 allocation methods, 6 disk scheduling algorithms
- **IPC:** message channels and shared memory
- **For studying:** 20 guided labs, 14 scenarios, 14 puzzles and an exam generator with worked solutions

None of the charts or explanations are pre-drawn. They all come from what the engine actually did. And if you use the same seed and the same commands, you get exactly the same run every time.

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
| `npm run experiments` | run all experiments, results go to `experiments/` |
| `npm run benchmark`, `npm run benchmark:browser` | speed on your machine |

## How it works

```text
React windows ── commands ──▶ Web Worker: Session ▶ Kernel ▶ event queue
      ▲                                  │   (journal, snapshots, replay)
      └────────── views, 11 per second ──┘
```

The kernel (`src/kernel`) is plain TypeScript with no React or browser code in it. That way the desktop, the labs, the tests and the experiments can all use the same engine.

Its whole state is one single object, and it only changes through commands and events that get recorded. That's the trick behind replay and time travel.

I used TypeScript, React, Vite, Zustand and Dexie. The charts are plain SVG and even the wallpapers are drawn by code.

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

The app is free to use and learn from, but please don't copy or republish the code. All rights reserved, see [LICENSE](LICENSE). The libraries and fonts keep their own licences, every build lists them in `third-party-licenses.md`.
