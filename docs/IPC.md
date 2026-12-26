# Inter-process communication

- Code: `src/kernel/ipc/IpcManager.ts`, shared variables in `src/kernel/core/Interpreter.ts`
- Scenarios: `src/features/scenarios/scenarios.ts`
- Tests: `tests/integration/kernel.test.ts`, `tests/unit/education.test.ts`
- Try it: IPC & Threads Lab, Guided Labs → *Inter-process communication*, or `resources` in the terminal

Processes have separate address spaces, so to talk to each other they need the kernel, or memory the kernel set up for them.

## Message passing

A named FIFO channel with limited room, like a conveyor belt that fits a few boxes. Pipes and message queues both use it.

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

With capacity 0 it's a *rendezvous*: sender and receiver have to meet.

The nice part is that synchronisation is built in. It costs a system call and a copy on each side. If you use a non-blocking send, check the result, or messages just disappear (see the scenario *Non-blocking send*).

## Shared memory

Variables several processes can read and write with normal instructions. `READ_SHARED` and `WRITE_SHARED` cost 1 ms like any other instruction and are **not** system calls.

Nothing gets copied through the kernel, but nothing is ordered either, so you have to add semaphores yourself.

## Comparison: four small values

| | Message passing | Shared memory with two semaphores |
| --- | ---: | ---: |
| System calls | 8 | 16 |
| Data copied through the kernel | yes | no |

Four values are four sends and four receives. The shared version needs wait and signal on both `empty` and `full` for each value, so 4 × 4 = 16. For tiny messages shared memory is *not* cheaper. It wins when each transfer is big.

## Signals and sockets

`kill`, `suspend` and `resume` work like SIGKILL, SIGSTOP and SIGCONT. You can't install handlers. There's no simulated network, sockets only show up in the comparison table.

## Limits

Channel names are global. Messages are short strings and copying them costs the same whatever the length. A channel doesn't know who reads from it, so a receiver whose senders are all gone waits forever. A real pipe would return end-of-file.
