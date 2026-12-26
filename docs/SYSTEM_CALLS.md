# System calls

- The list: `SYSCALLS` in `src/kernel/core/Interpreter.ts`
- Tests: `tests/integration/kernel.test.ts`
- Try it: X-Ray on any app, Kernel Inspector filtered by `SYSTEM_CALL`, or `trace <pid>` in the terminal

These calls look like POSIX calls but they're simulated and never reach your computer's kernel.

A program can't touch devices, page tables or other processes by itself. It has to ask the kernel with a *trap*, which switches the CPU to kernel mode, does one job and returns. Like at a bank: you don't walk into the vault, you fill in a form at the counter.

```mermaid
sequenceDiagram
  participant T as Thread (user mode)
  participant C as CPU
  participant K as Kernel
  T->>C: instruction READ
  C->>K: mode = kernel, syscallCost ms pass
  K->>K: check arguments, act atomically, log SYSTEM_CALL
  alt can finish now
    K-->>T: result, mode = user
  else must wait
    K->>K: thread becomes WAITING, scheduler runs
    Note over K: later: interrupt, thread READY
    K-->>T: result when dispatched again
  end
```

## The calls

| Group | Instruction → name shown |
| --- | --- |
| Processes | FORK → `fork`, EXEC → `exec`, WAIT_CHILD → `wait`, YIELD → `yield`, EXIT → `exit`, SLEEP → `sleep` |
| Memory | ALLOCATE → `allocate`, FREE → `free` |
| Files | OPEN → `open`, READ → `read`, WRITE → `write`, CLOSE → `close` |
| Devices | IO, DISK → `ioctl`; WAIT_INPUT → `read` |
| Synchronization | ACQUIRE → `lock`, RELEASE → `unlock`, WAIT → `sem_wait`, SIGNAL → `sem_post` |
| Communication | SEND → `send`, RECV → `recv` |

`COMPUTE`, `MEM`, `READ_SHARED`, `WRITE_SHARED` and `ADD` are **not** system calls. A memory access can still end up in the kernel through a page fault, but that's an exception, the program didn't ask for it.

| Way into the kernel | Cause | Synchronous? |
| --- | --- | --- |
| System call | the program asks | yes |
| Exception (page fault, segmentation fault) | the current instruction | yes |
| Interrupt | a device | no |

## Cost

Each call costs `syscallCost` virtual ms. On the desktop that's 1 ms so you can see it, real ones take well under a microsecond. Labs and textbook problems use 0.

A system call isn't a context switch, it's a *mode* switch: same process, same address space. A context switch only follows if the caller blocks or gets preempted.

## Errors

Like in POSIX, a failed call returns −1 with a reason, e.g. `-1 (/x: no such file or directory)`. Two things kill the process: an address outside its space, and releasing a lock it doesn't own.

## Limits

There are no users, so apart from read-only files and system processes nothing is refused for lack of permission. Real lock libraries skip the kernel when a lock is free (futex). Here every lock operation is a call.
