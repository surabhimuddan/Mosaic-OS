# Inter-process communication

| | |
| --- | --- |
| Implementation | `src/kernel/ipc/IpcManager.ts`; shared variables in `src/kernel/core/Interpreter.ts` |
| Scenarios | `src/features/scenarios/scenarios.ts` |
| Tests | `tests/integration/kernel.test.ts`, `tests/unit/education.test.ts` |
| Try it | IPC & Threads Lab; Guided Labs → *Inter-process communication*; terminal: `resources` |

Processes have separate address spaces, so they need the kernel, or memory the kernel arranged, to talk.

## Message passing

- **Definition:** a named, bounded FIFO channel in the kernel. One structure models both pipes and message queues.
- **Intuition:** a conveyor belt with room for a few boxes.

```text
send(channel, data):
    if a receiver is waiting: give it the message, wake it
    else if there is room:    buffer it
    else if non-blocking:     return 0 (message refused)
    else:                     sleep until there is room

receive(channel):
    take the oldest message (and let one blocked sender move in)
    if there is none: sleep, or return empty when non-blocking
```

Capacity 0 is a **rendezvous**: sender and receiver must meet.

- **Complexity:** O(1) amortised per message; O(capacity) space per channel.
- **Advantages:** synchronisation is built in, and it would work across machines. **Disadvantages:** a system call and a copy per message on each side.
- **Common mistake:** a non-blocking send whose result nobody checks. Messages vanish: scenario *Non-blocking send*.

## Shared memory

- **Definition:** variables visible to several processes, read and written with ordinary instructions.
- `READ_SHARED` and `WRITE_SHARED` cost 1 ms like any instruction and are **not** system calls.
- **Advantages:** no copying through the kernel. **Disadvantages:** no ordering either; you must add semaphores.
- **Common mistake:** assuming that a write is seen in the right order without synchronisation.

## Worked comparison: four small values

| | Message passing | Shared memory with two semaphores |
| --- | ---: | ---: |
| System calls | 8 | 16 |
| Data copied through the kernel | yes | no |

Four values cost four sends and four receives. The shared version needs wait and signal on `empty` and `full` for each value: 4 × 4 = 16. So for tiny messages, shared memory is *not* cheaper. Its advantage appears when each transfer is large.

## Signals and sockets

`kill`, `suspend` and `resume` act like SIGKILL, SIGSTOP and SIGCONT. Handlers cannot be installed. Sockets appear only in the comparison table; there is no simulated network.

## Assumptions and limits

Channel names are global. Message contents are short strings, and copying cost does not depend on their length. A channel does not know its readers, so a receiver whose senders have all exited waits forever, where a real pipe would return end-of-file.
