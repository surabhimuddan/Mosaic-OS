# Architecture

There's no server. The simulated OS runs in a Web Worker, and a React desktop on the main thread sends it commands and draws what comes back.

## Overview

```mermaid
flowchart TB
  subgraph main["Main thread: the desktop"]
    apps["19 apps<br/>src/apps"]
    wm["Window manager<br/>src/desktop"]
    xray["X-Ray Mode<br/>src/features/xray"]
    stores["Zustand stores<br/>src/stores"]
    client["Kernel client<br/>src/workers/client.ts"]
  end
  subgraph worker["Web Worker: the live machine"]
    host["KernelHost<br/>src/workers/KernelHost.ts"]
    session["Session: journal and snapshots<br/>src/kernel/debugging/Session.ts"]
    kernel["Kernel<br/>src/kernel/core/Kernel.ts"]
    state[("KernelState<br/>plain data")]
  end
  db[("IndexedDB<br/>src/storage/db.ts")]
  labs["Isolated lab engines<br/>src/kernel/**"]

  apps --> stores
  wm --> client
  apps -->|"commands"| client
  client <-->|"typed messages<br/>src/workers/protocol.ts"| host
  host --> session --> kernel --> state
  host -->|"view, log, Gantt, samples"| client --> stores
  stores --> xray
  stores --> db
  apps -->|"pure functions"| labs
```

The engine is used in two ways:

- **Live machine:** Task Manager, System Monitor, Terminal, Files, X-Ray, Kernel Inspector and every window share one `Session` in the worker.
- **Isolated runs:** the labs, Algorithm Battle, exams, challenges and experiments each start their own and share nothing.

The labs aren't a second implementation. Scheduler Lab runs a normal `Kernel` without the UI (`src/kernel/scheduling/CpuLab.ts`). The disk lab and the live disk both call `pickNext` (`src/kernel/io/DiskScheduler.ts`), and the replacement lab and the live memory manager both call `chooseVictim` (`src/kernel/memory/ReplacementPolicy.ts`).

## Layers

1. **Kernel** (`src/kernel`): plain TypeScript, no React, no DOM. Runs in Node too, which is how the tests, benchmarks and experiments use it.
2. **Host** (`src/workers`): turns real time into virtual time, answers requests, posts a view about every 90 ms.
3. **Stores** (`src/stores`): the last view, recent log, windows, settings, progress.
4. **UI** (`src/desktop`, `src/apps`, `src/ui`, `src/features`).

Imports only go downwards. If the kernel ever imports something from `src/apps`, that's a bug.

## One state object

Everything about the simulated machine is in `KernelState` (`src/kernel/core/types.ts`): processes, threads, CPUs, page tables, frames, TLB, locks, channels, files, the disk queue, the random generator, counters, even the event queue. The managers (`CpuManager`, `MemoryManager`, `ProcessManager`, ...) are classes without any state of their own.

That makes a lot of things easy:

- a checkpoint is just a copy of the object
- replay, time travel and branching need no extra code per subsystem
- two runs can be compared with one hash (`fingerprint` in `src/kernel/debugging/Session.ts`)
- the invariant checks (`src/kernel/debugging/Invariants.ts`) can look at everything at once

The log, Gantt segments and samples are *not* part of it. They live in the `Recorder` (`src/kernel/metrics/Timeline.ts`) in fixed-size buffers, because they describe the run but never influence it.

## What happens when you open an app

```mermaid
sequenceDiagram
  actor You
  participant W as Window manager
  participant C as controller.ts
  participant K as Kernel (worker)
  participant S as Scheduler
  You->>W: open Calculator
  W->>W: window appears at once
  W->>C: openApp("calculator")
  C->>K: spawn command: name, pages, start-up program
  K->>K: PCB, page table, PROCESS_ARRIVAL event
  K->>S: SCHEDULER_INVOKED
  S-->>K: PROCESS_DISPATCHED
  K-->>C: pid, then views of its progress
  You->>W: press a key
  W->>C: act("key 7", work)
  C->>K: input command (keyboard interrupt)
```

The window is real and shows up immediately. The process behind it is simulated and pays for its start-up in virtual time. Closing the window kills the process, and killing the process (Task Manager, `kill`) closes the window. That's all in `src/desktop/controller.ts`.

## Inside the kernel

```mermaid
flowchart LR
  K[Kernel.step] --> Q[EventQueue]
  K --> I[Interpreter]
  K --> CPU[CpuManager] --> P[10 policies]
  I --> MEM[MemoryManager] --> R[ReplacementPolicy]
  I --> SYNC[SynchronizationManager] --> G[WaitForGraph]
  I --> IPC[IpcManager]
  I --> FS[FileManager] --> VFS[VirtualFileSystem]
  I --> IO[IOManager] --> D[DiskScheduler]
  I --> PM[ProcessManager]
  MEM --> IO
  FS --> IO
  CPU --> PM
```

## UI

- React 19 for windows and panels. Charts and diagrams are plain SVG in `src/ui`, so every shape can link to the kernel event behind it. The wallpaper is a canvas (`src/desktop/scene.ts`).
- The four themes are sets of CSS variables in `src/styles`.
- Apps load on demand (`src/desktop/registry.tsx`).
- Everything you make is saved in IndexedDB with Dexie (`src/storage/db.ts`) and checked with Zod when it's read back (`src/storage/schemas.ts`).

For the reasons see [DECISIONS.md](DECISIONS.md). If you want to read the code, start with [CODEBASE_TOUR.md](CODEBASE_TOUR.md).
