# Codebase tour

About 9,000 lines of kernel, and an interface around it. Read it in this order.

## The first five files

1. **`src/kernel/core/types.ts`**: every noun in the system. `Instr`, `Thread`, `Process`, `Cpu`, `Frame`, `KernelState`. Read it slowly; the rest is verbs.
2. **`src/kernel/core/EventQueue.ts`**: a heap with cancellation. Small and self-contained.
3. **`src/kernel/core/Kernel.ts`**: `step()` is the whole simulation in one method. `applyCommand()` is the only door from outside.
4. **`src/kernel/scheduling/CpuManager.ts`**, next to `src/kernel/scheduling/RoundRobin.ts`: mechanism and policy side by side.
5. **`src/kernel/debugging/Session.ts`**: replay, snapshots and branching in about 200 lines, possible only because of file 1.

**Exercise while reading:** set a breakpoint in `Kernel.step`, run one test (`npx vitest run tests/algorithms/scheduling.test.ts`), and write down the first ten events of the Round Robin case before you look at them.

## Map

```text
src/
  kernel/            the simulator; no React, no browser
    core/            events, clock, interpreter, configuration, commands
    process/         PCB, states, fork, wait
    scheduling/      ten policies, one mechanism, headless runner
    memory/          paging, replacement, TLB, contiguous, buddy, segments
    synchronization/ mutex, semaphore, live manager, concurrency VM, problems
    deadlock/        Banker, detection, wait-for graph
    ipc/ io/ filesystem/
    metrics/         definitions of waiting, turnaround, …; ring buffers
    debugging/       sessions, views, invariants, explanations
    shell/           terminal commands
  workers/           host, client and message types
  stores/            Zustand stores
  storage/           IndexedDB and validation
  desktop/           windows, taskbar, wallpaper, app registry, controller
  apps/              one folder per app
  features/          labs, exam, challenges, experiments, X-Ray, scenarios
  ui/                Gantt, charts, controls, kernel drawings
tests/  benchmarks/  scripts/  experiments/  docs/
```

## Follow one thing all the way

**A key press in the Calculator**

`src/apps/calculator/CalculatorApp.tsx` calls `act` → `src/desktop/controller.ts` dispatches an `input` command → `src/workers/client.ts` posts it → `src/workers/KernelHost.ts` hands it to the session → `Kernel.applyCommand` appends work and raises an interrupt → `ProcessManager.wake` → `CpuManager.schedule` → `Interpreter.execute` → `MemoryManager.access` for each reference.

**A Gantt bar**

`CpuManager.closeSegment` records it with the sequence number of the dispatch decision → `src/kernel/metrics/Timeline.ts` keeps it → `src/ui/Gantt.tsx` draws it → a click looks up the event and `src/kernel/debugging/Explain.ts` explains it.

**A page fault**

`Interpreter.apply('MEM')` → `MemoryManager.access` → `fault` → `resolve` → `chooseVictim` → `IOManager.pageOut` / `pageIn` → `onDispatch` → `onDiskComplete` → `MemoryManager.onPageIn` → `wake` → the same instruction again.

## Rules that keep it working

- The kernel never reads the host clock or `Math.random`.
- State changes only through `Kernel.dispatch` or an event handler.
- Programs (`Thread.program`) are replaced, never edited in place, because snapshots share them.
- When an event's cause disappears, cancel the event.
- An explanation may only use data attached to the event.
- Every number on screen comes from `KernelView` or a lab result. If you type a constant into a chart, something is wrong.

## Recipes

| I want to add… | Touch |
| --- | --- |
| a scheduler | a file in `src/kernel/scheduling`, `index.ts` there, `SCHEDULERS` in `src/kernel/core/SystemConfig.ts`, a golden test |
| a replacement policy | `chooseVictim`, `REPLACEMENT_POLICIES` and `ONLINE_REPLACEMENT` |
| a disk algorithm | `pickNext`, `DISK_ALGORITHMS`, `DISK_NAMES` |
| a terminal command | the `commands` table in `src/kernel/shell/Shell.ts` |
| an app | a folder in `src/apps`, one entry in `src/desktop/registry.tsx`, an icon in `src/desktop/PixelIcon.tsx` |
| an instruction | `Instr`, `cost` and `apply` in the interpreter, a text in `src/ui/instr.ts`, `fuzzProgram` |
| a scenario | `src/features/scenarios/scenarios.ts` |

TypeScript points out most forgotten places, because the option lists are typed as `Record<…Id, …>`.
