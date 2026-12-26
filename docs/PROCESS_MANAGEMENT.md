# Processes and threads

- Code: `src/kernel/process/ProcessManager.ts`, types in `src/kernel/core/types.ts`
- Tests: `tests/integration/kernel.test.ts`, `tests/scenarios/fuzz.test.ts`
- Try it: Task Manager → select a process, or Guided Labs → *Process creation and states*

A program is a list of instructions. A process is that program running, plus everything the kernel has to remember about it: identity, address space, open files. A thread is the part that gets scheduled: a program counter, registers and a state. Every process here has at least one thread, and the scheduler only deals with threads.

## The PCB

| Textbook field | Here |
| --- | --- |
| PID, parent PID | `Process.pid`, `Process.ppid` |
| State | `Thread.state`; a process's state is derived from its threads by `processState` |
| Program counter | `Thread.pc`, an index into the program |
| Registers | `Thread.regs`: named values such as `fd`, `msg`, or the value last read |
| Scheduling | `Process.priority`, `Thread.level`, `Thread.sliceUsed`, `Thread.readyOrder` |
| Memory | `Process.pages`; the page table is in `KernelState`, keyed by PID |
| Open files | `Process.openFiles`, descriptors start at 3 |
| Accounting | `cpuTime`, `readyTime`, `blockedTime`, `contextSwitches`, `pageFaults` |

## States

```mermaid
stateDiagram-v2
  [*] --> NEW
  NEW --> READY: admitted on arrival
  READY --> RUNNING: dispatched
  RUNNING --> READY: quantum over, preempted, yield
  RUNNING --> WAITING: I/O, lock, page fault, message
  WAITING --> READY: event happened
  READY --> SUSPENDED_READY: suspend
  SUSPENDED_READY --> READY: resume
  WAITING --> SUSPENDED_WAITING: suspend
  SUSPENDED_WAITING --> WAITING: resume
  SUSPENDED_WAITING --> SUSPENDED_READY: event happened
  RUNNING --> TERMINATED: exit
  TERMINATED --> [*]: reaped by parent
```

`TRANSITIONS` has exactly the legal moves and anything else throws, so a wrong state change can't go unnoticed. When a process is killed, any state can go to TERMINATED.

There's no direct WAITING → RUNNING. A thread that wakes up always joins the ready queue first, even if the CPU is idle.

## spawn, fork, exec, wait

- **Spawn** creates the PCB and the page table, reserves backing store for every page and schedules a `PROCESS_ARRIVAL`. It fails cleanly if there's no room or 256 processes are already alive.
- **`FORK`** makes a child with a copy of the registers and the page *count*. Both continue after the call. The parent finds the child's PID in register `fork`, the child finds 0. The instruction can also name a separate program for the child. Pages have no contents, so there's no copy-on-write.
- **`EXEC`** replaces the program and the name. PID, parent, open files and page count stay. (A real `exec` also builds a new address space.)
- **`WAIT_CHILD`** blocks until a child exits and collects its exit status.

A finished process nobody waited for is a *zombie*. It has no memory, locks or CPU time, just a table entry. If the parent exits first, `init` (PID 1) adopts the children.

## Context switch

1. Finish the accounting of the running thread and cancel its burst and quantum events.
2. Put it in READY (preempted) or WAITING (blocked).
3. Pick the next thread. If it's a different one than last time on this CPU, charge `contextSwitchCost` ms.
4. If the *process* changed and the TLB has no ASIDs, flush the TLB.

Continuing the same thread is free, and so is the very first dispatch on a CPU. Both rules are in `CpuManager.dispatch`.

The switch itself is only the direct cost (experiment A3). The cold TLB afterwards is the indirect one, and you can see it in System Monitor's TLB counters.

## Example: fork three times

A process calls fork three times in a row, and so does every child from that point on.

| After fork | Processes |
| ---: | ---: |
| 0 | 1 |
| 1 | 2 |
| 2 | 4 |
| 3 | 8 |

n forks give 2ⁿ processes, 2ⁿ − 1 of them new. Run it in IPC & Threads Lab or type `fork 3` in the terminal, then look at the process tree.

## Complexity

Admission and state changes are O(1). Picking the next thread is O(r) because `selectNext` goes through the ready queue. A real kernel would use a heap or a list per priority. A plain loop is easier to read, and the explanations need every candidate anyway.

## Threads vs. processes

| | Threads of one process | Separate processes |
| --- | --- | --- |
| Address space | shared | separate |
| Shared variables | visible to all | need IPC |
| TLB on switch | kept | flushed (without ASIDs) |
| A crash | ends the whole process | ends one process |

These are simulated threads. They have nothing to do with the Web Worker the engine runs in.

## Common mix-ups

- A process waiting for I/O is *not* on the CPU. It's in WAITING and someone else can run.
- Zombies don't use memory, only a table entry.
- Waiting time doesn't include I/O, only time in READY.

## Limits

Programs have no branches, so a child can't check for `fork() == 0`. If the child should do something else, its program is part of the instruction. Kill, suspend and resume stand in for signals. There are no process groups, sessions or users.
