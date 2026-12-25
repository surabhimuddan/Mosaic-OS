# Architecture

MOSAIC OS is a browser application with no server. A discrete-event simulation of an operating system runs in a Web Worker; a React desktop in the main thread sends it commands and draws what it reports. Nothing here is a real operating system: no host process, memory, disk or scheduler is touched.

## The big picture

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

There are two ways to use the same engine:

| Path | Used by | Where it runs |
| --- | --- | --- |
| **Live machine** | Task Manager, System Monitor, Terminal, Files, X-Ray, Kernel Inspector and every window | Worker, one shared `Session` |
| **Isolated engines** | Scheduler Lab, Memory Lab, Sync Lab, Deadlock Lab, Disk Lab, Algorithm Battle, Exam Mode, Challenges, experiments | Wherever they are called; no shared state |

The isolated labs are not a second implementation. The Scheduler Lab runs a headless `Kernel` (`src/kernel/scheduling/CpuLab.ts`). The disk lab and the live disk call the same `pickNext` (`src/kernel/io/DiskScheduler.ts`), and the replacement lab and the live memory manager call the same `chooseVictim` (`src/kernel/memory/ReplacementPolicy.ts`).

## Layers and the rule between them

1. **Kernel** (`src/kernel`): TypeScript with no React, DOM or browser API. It can run in Node, which is how the tests, benchmarks and experiments use it.
2. **Host** (`src/workers`): turns real time into virtual time, answers requests, and posts a view about every 90 ms.
3. **Stores** (`src/stores`): the last view, recent log, windows, preferences, progress.
4. **Interface** (`src/desktop`, `src/apps`, `src/ui`, `src/features`).

Imports only point downwards. If you find the kernel importing from `src/apps`, that is a bug.

## All state is one value

Every mutable fact about the simulated machine is in `KernelState` (`src/kernel/core/types.ts`): processes, threads, CPUs, page tables, frames, TLB, locks, channels, files, disk queue, random generator, counters and the event queue itself. The managers (`CpuManager`, `MemoryManager`, `ProcessManager`, …) are stateless classes that hold only a reference to the kernel.

That one decision buys several features cheaply:

- a checkpoint is a copy of one value;
- replay, time travel and branching need no per-subsystem code;
- two runs can be compared with a single hash (`fingerprint` in `src/kernel/debugging/Session.ts`);
- the invariant checker (`src/kernel/debugging/Invariants.ts`) can see everything at once.

What is deliberately *outside* the state is the `Recorder` (`src/kernel/metrics/Timeline.ts`): log, Gantt segments and metric samples. They describe the run, they never influence it, and they are kept in bounded ring buffers.

## What happens when you double-click an app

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

The window is real interface and appears immediately; the process behind it is simulated and pays for its start-up in virtual time. Closing the window kills the process, and killing the process (Task Manager, `kill`) closes the window. The binding is in `src/desktop/controller.ts`.

## Component view of the kernel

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

## Interface choices

- React 19 renders windows and panels. Charts, Gantt bars and diagrams are hand-written SVG in `src/ui`, so each shape can link to the kernel event that caused it. The wallpaper is a canvas generated by `src/desktop/scene.ts`.
- Four themes are sets of CSS custom properties in `src/styles`.
- Apps are loaded on demand (`src/desktop/registry.tsx`), so opening the desktop does not download every lab.
- Everything you make is stored in IndexedDB through Dexie (`src/storage/db.ts`), and every value read back is validated with Zod (`src/storage/schemas.ts`).

The reasons and the rejected alternatives are in [DECISIONS.md](../DECISIONS.md). A guided reading order is in [CODEBASE_TOUR.md](CODEBASE_TOUR.md).
