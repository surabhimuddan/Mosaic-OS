# Simulation engine

The engine keeps a queue of future events. It takes the earliest one, applies it, and jumps the clock to that time.

- Code: `src/kernel/core/Kernel.ts`, `src/kernel/core/EventQueue.ts`, `src/kernel/core/Interpreter.ts`
- Event types and their order: `src/kernel/core/EventTypes.ts`
- Replay and snapshots: `src/kernel/debugging/Session.ts`
- To see it: Kernel Inspector → *Events and reasons*, then *Time travel*

## Why not a tick per millisecond?

Nothing interesting happens between two events. A process with 40 ms left just runs, so a tick loop would do 40 rounds for nothing. It's also exact: a 5 ms burst ends at 5 ms, and you never have to decide how small a tick should be.

## The loop

```text
while the queue holds work:
    e   = pop the event with the smallest (time, priority, sequence)
    now = e.time
    handler[e.type](e)          # may push new events, may cancel old ones
```

That's `Kernel.step`. Time is a whole number of virtual milliseconds and never comes from the real clock.

```mermaid
flowchart LR
  A[PROCESS_ARRIVAL] --> B[SCHEDULER_INVOKED]
  B --> C[CONTEXT_SWITCH_COMPLETED]
  C --> D{instruction}
  D -->|COMPUTE ends| E[CPU_BURST_COMPLETE] --> D
  D -->|quantum over| F[TIME_QUANTUM_EXPIRED] --> B
  D -->|IO| G[IO_COMPLETED] --> B
  D -->|page fault or file| H[DISK_DISPATCH] --> I[DISK_COMPLETED] --> B
```

## Ties

Several things often happen in the same millisecond. `EVENT_PRIORITY` fixes the order:

| Order | Event | Consequence |
| ---: | --- | --- |
| 0 | CPU burst complete | A burst that ends exactly on its quantum is a completion, not a preemption |
| 1 | I/O and disk completions | Woken threads are ready before the scheduler looks |
| 2 | Process arrival | An arrival queues **ahead** of a process whose quantum expires now |
| 3 | Quantum expired | |
| 4 | Context switch complete | |
| 5 | Aging tick, priority boost | |
| 7 | Disk dispatch | The disk sees every request submitted in this instant |
| 8 | Scheduler | It runs once per instant, after everything that could change the ready queue |
| 9 | Metrics sample | It observes a settled state |

If it's still a tie, the event that was added first wins. Textbooks differ on some of these, so check the convention before you compare answers.

## The event queue

A binary min-heap, so `push` and `pop` are O(log n). `cancel` is O(1) because it only marks the event. It gets dropped when it reaches the top, or when the heap is compacted because too many piled up. Cancelling matters: when a thread is preempted, its "burst complete" event must not fire.

*Background* events (samples, aging ticks, boosts) don't keep a run alive. Otherwise a finished machine would sample itself forever.

## Programs

A simulated program is a finite list of instructions (`Instr` in `src/kernel/core/types.ts`): `COMPUTE`, `MEM`, `IO`, `DISK`, `SLEEP`, `READ_SHARED`, `WRITE_SHARED`, `ADD`, `ACQUIRE`, `RELEASE`, `WAIT`, `SIGNAL`, `ALLOCATE`, `FREE`, `FORK`, `EXEC`, `WAIT_CHILD`, `SEND`, `RECV`, `OPEN`, `READ`, `WRITE`, `CLOSE`, `YIELD`, `WAIT_INPUT`, `EXIT`. There are no jumps, so every program ends. A thread that runs 20,000 instructions without any time passing gets stopped too.

Text typed by the user is never executed. The terminal looks commands up in a table (`src/kernel/shell/Shell.ts`) and the calculator has its own small parser.

## Randomness

`src/kernel/core/RandomGenerator.ts` is a seeded generator, and its state is part of `KernelState`. Same seed + same commands = same run, and a snapshot also restores the position in the random sequence. `Math.random` isn't used in the kernel.

## Journal and snapshots

Everything that comes from outside (open an app, kill, change the quantum, write a file) is a `Command` (`src/kernel/core/Commands.ts`). `Session` writes each one to a journal, together with the step it was applied at.

```text
state at step n = replay(nearest snapshot before n, journal entries after it, until step n)
```

- There's a snapshot every 250 events. After 24 of them, every second one is dropped and the interval doubles, so memory stays bounded.
- Snapshots share the program arrays of the threads. That's safe because programs get replaced, never edited, and it cut a snapshot from about 35 ms to 0.2–0.4 ms.
- *Branching* loads a past step into a new session that goes its own way.
- A saved run contains the fingerprint of its final state. After a replay the two are compared, and Kernel Inspector shows whether they match.

## Virtual and real time

At 1× the machine does 20 virtual ms per real second, slow enough to watch. *Max* goes as fast as a budget of 14 ms per turn allows. Speed only changes when events are processed, not their virtual times, so it doesn't affect any metric.

## Assumptions

- 1 virtual ms is the smallest unit. Memory references take 0 ms, their nanosecond costs only show up in the TLB and access time numbers.
- Kernel code is free except for the configured system call and context switch costs. Interrupt handlers are free too.
- All cores are the same and share one ready queue.

## Speed

Roughly 250,000–410,000 events per second in Node 22 depending on the trace level, and 6–9 ms to jump anywhere in a long run. More in [BENCHMARKS.md](BENCHMARKS.md).

## Easy ways to break it

- `Date.now()` or `Math.random()` in the kernel. Replay breaks.
- Changing state from the UI instead of sending a command. It's not in the journal, so it's gone after a replay.
- Not cancelling an event when its reason goes away.
- Adding an event in the past. The invariant checks catch this one.
