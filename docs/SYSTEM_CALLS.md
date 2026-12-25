# System calls

| | |
| --- | --- |
| Table of calls | `SYSCALLS` in `src/kernel/core/Interpreter.ts` |
| Tests | `tests/integration/kernel.test.ts` |
| Try it | X-Ray on any app; Kernel Inspector filtered by `SYSTEM_CALL`; terminal: `trace <pid>` |

> These calls are **simulated**. They follow the shape of POSIX calls and never reach your computer's kernel.

## Definition and intuition

User programs cannot touch devices, page tables or other processes. They ask the kernel through a controlled door: a *trap* that switches the CPU to kernel mode, does one job, and returns. You do not walk into a bank's vault; you fill in a form at the counter.

## Life of a call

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

**Not system calls:** `COMPUTE`, `MEM`, `READ_SHARED`, `WRITE_SHARED`, `ADD`. A memory access may still enter the kernel through a page fault. That is an *exception*: the program did not ask for it.

| Way into the kernel | Cause | Synchronous? |
| --- | --- | --- |
| System call | the program asks | yes |
| Exception (page fault, segmentation fault) | the current instruction | yes |
| Interrupt | a device | no |

## Cost

Each call costs `syscallCost` virtual ms, 1 ms on the desktop machine so that you can see it. Real calls take well under a microsecond. Textbook problems and the labs use 0.

- **Complexity:** entering is O(1); the work depends on the call.
- **Common mistakes:** "a system call is a context switch". It is a *mode* switch: same process, same address space. A context switch follows only if the caller blocks or is preempted.

## Errors

As in POSIX, a failed call returns −1 with a reason, for example `-1 (/x: no such file or directory)`. Two errors end the process: an address outside its space, and releasing a lock it does not own.

## Assumptions and limits

There are no user IDs, so nothing is refused for lack of privilege, apart from read-only files and system processes that cannot be killed. Real lock libraries avoid the kernel when a lock is free (futex); here every lock operation is a call.
