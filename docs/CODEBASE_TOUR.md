# Codebase tour

Roughly in the order I'd read it.

## Start with these five files

1. `src/kernel/core/types.ts` has all the data types: `Instr`, `Thread`, `Process`, `Cpu`, `Frame`, `KernelState`. Take your time with this one, the rest builds on it.
2. `src/kernel/core/EventQueue.ts` is a heap with cancellation. Small, no dependencies.
3. `src/kernel/core/Kernel.ts`: `step()` is the whole simulation in one method, and `applyCommand()` is the only way in from outside.
4. `src/kernel/scheduling/CpuManager.ts` next to `src/kernel/scheduling/RoundRobin.ts`, so you see the mechanism and the policy side by side.
5. `src/kernel/debugging/Session.ts` does replay, snapshots and branching.

A good exercise: set a breakpoint in `Kernel.step`, run `npx vitest run tests/algorithms/scheduling.test.ts`, and try to write down the first ten events of the Round Robin case before looking at them.

## Folders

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

## Following one thing through the code

**A key press in the Calculator**

`src/apps/calculator/CalculatorApp.tsx` calls `act` → `src/desktop/controller.ts` dispatches an `input` command → `src/workers/client.ts` posts it → `src/workers/KernelHost.ts` hands it to the session → `Kernel.applyCommand` appends work and raises an interrupt → `ProcessManager.wake` → `CpuManager.schedule` → `Interpreter.execute` → `MemoryManager.access` for each reference.

**A Gantt bar**

`CpuManager.closeSegment` records it with the sequence number of the dispatch decision → `src/kernel/metrics/Timeline.ts` keeps it → `src/ui/Gantt.tsx` draws it → a click looks up the event and `src/kernel/debugging/Explain.ts` explains it.

**A page fault**

`Interpreter.apply('MEM')` → `MemoryManager.access` → `fault` → `resolve` → `chooseVictim` → `IOManager.pageOut` / `pageIn` → `onDispatch` → `onDiskComplete` → `MemoryManager.onPageIn` → `wake` → the same instruction again.

## Rules

- The kernel never reads the real clock or `Math.random`.
- State only changes through `Kernel.dispatch` or an event handler.
- `Thread.program` gets replaced, never edited, because snapshots share it.
- If the reason for an event goes away, cancel the event.
- Explanations only use data that's attached to the event.
- Numbers on screen come from `KernelView` or a lab result. If you're typing a constant into a chart, something's wrong.

## Adding things

| I want to add… | Touch |
| --- | --- |
| a scheduler | a file in `src/kernel/scheduling`, `index.ts` there, `SCHEDULERS` in `src/kernel/core/SystemConfig.ts`, a golden test |
| a replacement policy | `chooseVictim`, `REPLACEMENT_POLICIES` and `ONLINE_REPLACEMENT` |
| a disk algorithm | `pickNext`, `DISK_ALGORITHMS`, `DISK_NAMES` |
| a terminal command | the `commands` table in `src/kernel/shell/Shell.ts` |
| an app | a folder in `src/apps`, one entry in `src/desktop/registry.tsx`, an icon in `src/desktop/PixelIcon.tsx` |
| an instruction | `Instr`, `cost` and `apply` in the interpreter, a text in `src/ui/instr.ts`, `fuzzProgram` |
| a scenario | `src/features/scenarios/scenarios.ts` |

TypeScript finds most of the places you forget, since the option lists are typed as `Record<…Id, …>`.
