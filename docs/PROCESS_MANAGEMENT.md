# Processes and threads

| | |
| --- | --- |
| Implementation | `src/kernel/process/ProcessManager.ts`, types in `src/kernel/core/types.ts` |
| Tests | `tests/integration/kernel.test.ts`, `tests/scenarios/fuzz.test.ts` |
| Try it | Task Manager → select a process; Guided Labs → *Process creation and states* |

## Definitions

A **program** is a list of instructions. A **process** is that program in execution, plus everything the kernel must remember about it: identity, address space, open files. A **thread** is the part that can be scheduled: a program counter, registers and a state. In MOSAIC every process has at least one thread, and the scheduler only ever handles threads.

## The process control block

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

The table `TRANSITIONS` contains exactly the legal moves. Any other transition throws, so an impossible state change cannot pass silently. Every state may also move to TERMINATED when the process is killed.

There is no direct WAITING → RUNNING. A woken thread always joins the ready queue, even if the CPU is idle.

## Creation, `fork`, `exec`, `wait`

- **Spawn** allocates the PCB, reserves backing store for every page, creates the page table and schedules a `PROCESS_ARRIVAL` event. It fails cleanly if the backing store cannot hold the process or 256 processes are alive.
- **`FORK`** creates a child with a copy of the parent's registers and page *count*. Both continue after the call: the parent finds the child's PID in register `fork`, the child finds 0. An instruction may instead name a separate child program. Page contents are not modelled, and pages are not shared copy-on-write.
- **`EXEC`** replaces the program and the name, and keeps PID, parent, open files and the page count. (A real `exec` also builds a new address space.)
- **`WAIT_CHILD`** blocks until a child has exited, and collects its exit status.

A finished process whose status nobody has collected is a **zombie**: it owns no memory, no locks and no CPU time, only a table entry. If the parent exits first, the children are adopted by `init` (PID 1), which the desktop machine always starts.

## Context switch

1. Settle the running thread's accounting, cancel its burst and quantum events.
2. Put it in READY (preempted) or WAITING (blocked).
3. Pick the next thread. If it differs from the last one on this CPU, charge `contextSwitchCost` ms in which no user work is done.
4. When the *process* changes and the TLB has no address-space identifiers, flush the TLB.

Redispatching the same thread costs nothing. The very first dispatch on a CPU is not a switch either. Both rules are in `CpuManager.dispatch`.

**Cost:** the direct cost is the switch time; the indirect cost is the cold TLB. Experiment A3 shows the first, and System Monitor's TLB counters show the second.

## Worked example

`fork-tree`: a process calls fork three times in a row, and so does every child from that point on.

| After fork | Processes |
| ---: | ---: |
| 0 | 1 |
| 1 | 2 |
| 2 | 4 |
| 3 | 8 |

n unconditional forks give 2ⁿ processes, 2ⁿ − 1 of them new. Run it in IPC & Threads Lab or type `fork 3` in the terminal, then look at the process tree.

## Complexity

Admission and state changes are O(1). Picking the next thread is O(r) in the ready threads, because `selectNext` scans the queue. A production kernel would use a heap or per-priority lists; a scan is easier to read, and every candidate has to be recorded for the explanation anyway.

## Threads compared with processes

| | Threads of one process | Separate processes |
| --- | --- | --- |
| Address space | shared | separate |
| Shared variables | visible to all | need IPC |
| TLB on switch | kept | flushed (without ASIDs) |
| A crash | ends the whole process | ends one process |

These are *simulated* threads. The Web Worker that runs the engine is unrelated to them.

## Common mistakes

- "A process that waits for I/O is still on the CPU." It is in WAITING; the CPU is given away.
- "Zombies use memory." They use one table entry.
- "Waiting time includes I/O." It does not: waiting is time in READY only.

## Limitations

Programs have no branches, so a child cannot act on `fork() == 0`; when parent and child should do different work, the child's program is given in the instruction. Signals are represented by kill, suspend and resume. There are no process groups, sessions or users.
