# Synchronization

- The VM: `src/kernel/synchronization/ConcurrencyVM.ts`
- Problems: `src/kernel/synchronization/Problems.ts`
- Primitives: `src/kernel/synchronization/Mutex.ts`, `src/kernel/synchronization/Semaphore.ts`
- Live kernel: `src/kernel/synchronization/SynchronizationManager.ts`
- Tests: `tests/algorithms/concurrency.test.ts`
- Try it: Sync Lab, Guided Labs 5–11

## How the lab works

Every problem is a few small programs, and one instruction is one atomic step. At each step you (or a fixed schedule) pick which thread goes next. So a race is never scripted or random. It comes from the order you picked, and the same order always gives the same result.

*Explore all schedules* goes through every reachable state (`explore`, breadth first) and reports:

- the shortest schedule that breaks an invariant
- the shortest schedule to a deadlock
- a livelock, meaning states from which no schedule can finish
- every final result and how many schedules lead to it

So instead of "I didn't see a race" you get "there is none". That only works for small programs. The number of states grows exponentially, so the search has a limit and tells you when it hits it.

| Problem | States | Result |
| --- | ---: | --- |
| Race, 2 threads, 1 increment each | 22 | 18 of 20 schedules lose an update |
| The same with a mutex or semaphore | 29 | always 2 |
| Peterson | 278 | no violation, no deadlock, no livelock |
| Peterson, first two lines swapped | 275 | both inside after 10 steps |
| Peterson without `turn` | 51 | both spin forever after 2 steps |
| Producer–consumer with semaphores | 73 | correct |
| The same, mutex taken first | 80 | deadlock after 4 steps |
| 5 philosophers, naive | 12,375 | deadlock after 15 steps |

(Producer–consumer here is 1 producer, 1 consumer, 2 items, 2 slots.)

## Race condition

`counter = counter + 1` is really three steps: read, add, write.

| T1 | T2 | counter |
| --- | --- | ---: |
| r = 0 | | 0 |
| | r = 0 | 0 |
| r = 1, write | | 1 |
| | r = 1, write | **1** |

Two increments, result 1. Everything from the read to the write is the *critical section*. A proper solution needs mutual exclusion, progress and bounded waiting.

The classic mistake is to check a flag and then set it. The other thread can do the same in between. `broken-flag` fails after 6 steps.

## Peterson's algorithm

```text
flag[i] = true          # I want to enter
turn = j                # but you may go first
while flag[j] and turn == j: wait
critical section
flag[i] = false
```

If both threads are in the loop, `turn` can only have one value, so exactly one of them waits.

It shows that mutual exclusion is possible with plain reads and writes. Nobody uses it in practice because modern CPUs reorder memory operations. This VM doesn't model that (it's sequentially consistent). Try swapping the first two lines or dropping `turn`, both versions are in the lab.

## Mutex

A lock with an owner. Take it if it's free, otherwise join a FIFO queue and block. On release it goes directly to the first waiter, so nobody can sneak in between and waiting is bounded. The price is a context switch on every contended release.

Releasing a lock you don't own is an error and kills the process in the live kernel. Locking twice means you deadlock with yourself.

## Semaphore

A counter with a queue. `wait` takes one if the value is positive and sleeps otherwise. `signal` wakes one sleeper, or increments if nobody's there.

The value never goes below 0 here and the queue is shown separately. In the classic notation −k means k waiters. Exam Mode explains both.

Semaphore or mutex? A mutex has an owner and protects data. A semaphore counts and can be signalled by a different thread, so it can also put events in order.

## Producer–consumer

```text
producer:  wait(empty)  lock(mutex)  put    unlock(mutex)  signal(full)
consumer:  wait(full)   lock(mutex)  take   unlock(mutex)  signal(empty)
```

`empty` starts at the capacity, `full` at 0. The order matters: if the consumer takes the mutex and then sleeps on `full`, the producer can never get in to wake it up.

The monitor version uses Mesa semantics. After waking up, a thread checks its condition again in a loop, because someone else may have been faster.

## Readers–writers

Many can read at once, a writer needs to be alone.

| Policy | Idea | Risk |
| --- | --- | --- |
| Readers first | the first reader locks out writers, the last lets them in | writers starve |
| Writers first | a waiting writer stops new readers | readers starve |
| Fair | everyone passes one turnstile | less overlap |

In the lab with 3 readers and 1 writer, readers-first lets the writer start after step 131 with 2 rounds and after **251** with 4 rounds. With the other two it's 86 and 80, no matter how many rounds the readers do. A wait that keeps growing with the readers is starvation.

## Dining philosophers

Five people, five forks, everyone needs two. If everyone grabs the left fork first, they all hold one and wait forever.

| Remedy | Coffman condition it breaks |
| --- | --- |
| Take the lower-numbered fork first | circular wait |
| A waiter admits one at a time to pick up both | hold and wait (atomic pick-up) |
| At most n − 1 at the table | circular wait cannot close |

The full search with four philosophers finds no deadlock for any of these.

## In the live kernel

The live machine uses the same `Mutex` and `Semaphore` functions. There, a blocked thread really leaves the CPU, the log shows `LOCK_REQUESTED`, `LOCK_ACQUIRED` and `LOCK_RELEASED`, and a cycle triggers deadlock detection ([DEADLOCK.md](DEADLOCK.md)). Run *Threads racing on a counter* in IPC & Threads Lab: with a mutex the counter gets to 10, without it only 5.

## Limits

Sequentially consistent, every pseudocode line is atomic, no spurious wake-ups, no priority inheritance.
