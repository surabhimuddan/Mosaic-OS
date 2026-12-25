# Simulation engine

**In one sentence:** the engine keeps a priority queue of future events, removes the earliest one, applies its effect, and jumps the clock to that moment.

| | |
| --- | --- |
| Implementation | `src/kernel/core/Kernel.ts`, `src/kernel/core/EventQueue.ts`, `src/kernel/core/Interpreter.ts` |
| Event types and tie order | `src/kernel/core/EventTypes.ts` |
| Replay and snapshots | `src/kernel/debugging/Session.ts` |
| Try it | Kernel Inspector → *Events and reasons*, then *Time travel* |

## Why discrete events instead of a tick per millisecond

Between two events nothing interesting changes: a process with 40 ms of work left simply runs. A tick loop would visit all 40 of those milliseconds; an event engine visits the end once. More important than speed, there is no question of "how fine is the tick", so 5 ms bursts end at exactly 5 ms.

## The loop

```text
while the queue holds work:
    e   = pop the event with the smallest (time, priority, sequence)
    now = e.time
    handler[e.type](e)          # may push new events, may cancel old ones
```

This is `Kernel.step`. Time is an integer number of virtual milliseconds. It is never read from the host clock.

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

## Ties are decided, never left to luck

Several things often happen at the same millisecond. `EVENT_PRIORITY` fixes the order:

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

Remaining ties use the insertion sequence number. Textbooks differ on some of these, so state the convention when you compare answers.

## The event queue

A binary min-heap: `push` and `pop` are O(log n). `cancel` is O(1), because it only marks the event; a cancelled event is dropped when it reaches the top, and the heap is compacted when too many accumulate. Cancelling matters: when a thread is preempted, its "burst complete" event must not fire.

Events marked *background* (metric samples, aging ticks, boosts) do not keep a run alive, otherwise a finished machine would sample itself forever.

## Programs

A simulated program is a finite list of instructions (`Instr` in `src/kernel/core/types.ts`): `COMPUTE`, `MEM`, `IO`, `DISK`, `SLEEP`, `READ_SHARED`, `WRITE_SHARED`, `ADD`, `ACQUIRE`, `RELEASE`, `WAIT`, `SIGNAL`, `ALLOCATE`, `FREE`, `FORK`, `EXEC`, `WAIT_CHILD`, `SEND`, `RECV`, `OPEN`, `READ`, `WRITE`, `CLOSE`, `YIELD`, `WAIT_INPUT`, `EXIT`. There are no jumps, so every program ends. The interpreter also stops a thread that executes 20,000 instructions without any time passing.

User text is never executed. The terminal looks commands up in a fixed table (`src/kernel/shell/Shell.ts`), and the calculator has its own small parser.

## Randomness

`src/kernel/core/RandomGenerator.ts` is a seeded generator whose state lives inside `KernelState`. The same seed and the same commands give the same run, and a snapshot also restores the position in the random sequence. `Math.random` is not used in the kernel.

## Commands, journal, snapshots

Everything from outside (open an app, kill, change the quantum, write a file) is a `Command` record (`src/kernel/core/Commands.ts`). `Session` writes each one to a journal with the step at which it was applied.

```text
state at step n = replay(nearest snapshot before n, journal entries after it, until step n)
```

- A snapshot is taken every 250 events. When 24 are exceeded, every second one is dropped and the interval doubles, so memory stays bounded.
- Snapshots share the threads' program arrays. Programs are replaced, never edited in place, so sharing is safe, and it cut the cost of one snapshot from about 35 ms to 0.2–0.4 ms in our benchmark.
- **Branching** restores a past step into a new session, which then goes its own way.
- **Verification**: a saved run carries the fingerprint of its final state. After replay the fingerprints are compared, and the Kernel Inspector tells you whether they match.

## Virtual time and real time

At 1× the live machine advances 20 virtual ms per real second, slow enough to watch. *Max* processes events as fast as a 14 ms budget per turn allows. Speed changes only when events are processed, never their virtual times, so no metric depends on it.

## Assumptions

- One virtual millisecond is the smallest unit. Memory references cost 0 ms of virtual time; their nanosecond costs appear only in the TLB and access-time calculations.
- Kernel code itself takes no time except the configured system call and context switch costs. Interrupt handlers are free.
- Cores are identical and share one ready queue.

## Measured

Measured in a Linux container with Node 22; the full table is in [EXPERIMENT_LOG.md](../EXPERIMENT_LOG.md). The bare engine processes roughly 250,000–410,000 events per second depending on trace level, and seeking to any point of a long run takes 6–9 ms.

## Common mistakes when extending it

- Reading `Date.now()` or `Math.random()` in the kernel: replay breaks.
- Changing state from the interface instead of dispatching a command: the change is not in the journal, so it disappears on replay.
- Forgetting to cancel an event when its cause goes away.
- Pushing an event in the past. The invariant checker reports it.
