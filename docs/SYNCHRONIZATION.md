# Synchronization

| | |
| --- | --- |
| Concurrency virtual machine | `src/kernel/synchronization/ConcurrencyVM.ts` |
| Problems | `src/kernel/synchronization/Problems.ts` |
| Primitives | `src/kernel/synchronization/Mutex.ts`, `src/kernel/synchronization/Semaphore.ts` |
| Live kernel | `src/kernel/synchronization/SynchronizationManager.ts` |
| Tests | `tests/algorithms/concurrency.test.ts` |
| Try it | Sync Lab; Guided Labs 5–11 |

## How the laboratory works

Each problem is a set of small programs. One instruction is one atomic step. At every step *you* (or a fixed schedule) choose which thread goes next. A race is therefore never played back from a script and never random: it is the consequence of the order that was chosen, and the same order gives the same result.

**Explore all schedules** goes further. `explore` visits every reachable state breadth first and reports:

- the shortest schedule that breaks an invariant;
- the shortest schedule to a deadlock;
- a livelock: states from which no schedule can ever finish;
- every final outcome, and how many schedules lead to it.

That turns "we did not see a race" into "there is none", for programs this small. The number of states grows exponentially, which is why the search has a limit and says so when it was reached.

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

(Producer–consumer: 1 producer, 1 consumer, 2 items, 2 slots.)

---

## Race condition

`counter = counter + 1` is three steps: read, add, write.

| T1 | T2 | counter |
| --- | --- | ---: |
| r = 0 | | 0 |
| | r = 0 | 0 |
| r = 1, write | | 1 |
| | r = 1, write | **1** |

Two increments, result 1. The *critical section* is the whole read-to-write stretch. A solution must give **mutual exclusion**, **progress** and **bounded waiting**.

**Common mistake:** checking a flag and then setting it. Between test and set the other thread can do the same: `broken-flag` fails in 6 steps.

## Peterson's algorithm

```text
flag[i] = true          # I want to enter
turn = j                # but you may go first
while flag[j] and turn == j: wait
critical section
flag[i] = false
```

- **Why it works:** if both are at the loop, `turn` has one value, so exactly one waits.
- **Complexity:** O(1) space and steps without contention; busy waiting otherwise.
- **Relevance:** a proof that mutual exclusion is possible with plain reads and writes. It is not used in practice: modern CPUs reorder memory operations, and this VM does not model that (it is sequentially consistent).
- **Mistakes to try:** swap the first two lines, or drop `turn`. Both variants are in the lab.

## Mutex

- **Definition:** a lock with an owner. **Steps:** take it if free, otherwise join a FIFO queue and block; release hands it directly to the first waiter.
- **Hand-off** means nobody can barge in between, so waiting is bounded. The price is a switch on every contended release.
- Releasing a lock you do not own is an error and ends the process in the live kernel. Locking twice deadlocks the thread with itself.
- **Complexity:** O(1) operations.

## Semaphore

- **Definition:** a counter with a queue. `wait`: if the value is positive, decrement, otherwise sleep. `signal`: wake one sleeper, otherwise increment.
- **Convention:** the value never goes below 0 here, and the queue is shown separately. In the classical notation −k means k waiters. Exam Mode explains both.
- **Semaphore or mutex?** A mutex is owned and protects data. A semaphore counts and can be signalled by another thread, so it can also order events.

## Producer and consumer

```text
producer:  wait(empty)  lock(mutex)  put    unlock(mutex)  signal(full)
consumer:  wait(full)   lock(mutex)  take   unlock(mutex)  signal(empty)
```

`empty` starts at the capacity, `full` at 0. **Order matters:** if the consumer locks the mutex and then sleeps on `full`, the producer can never enter to wake it.

The monitor version uses condition variables with *Mesa* semantics: after waking, a thread checks its condition again in a loop, because another thread may have been faster.

## Readers and writers

Many may read together; a writer needs the data alone.

| Policy | Idea | Risk |
| --- | --- | --- |
| Readers first | the first reader locks out writers, the last lets them in | writers starve |
| Writers first | a waiting writer stops new readers | readers starve |
| Fair | everyone passes one turnstile | less overlap |

Measured in the lab with 3 readers and 1 writer: the first write starts after step 131 under readers-first with 2 rounds and **251 with 4 rounds**, but after 86 or 80 steps under the others, however many rounds the readers want. A wait that grows with the readers' appetite is starvation.

## Dining philosophers

Five people, five forks, everyone needs two. If each takes the left fork first, all hold one and wait: a cycle.

| Remedy | Coffman condition it breaks |
| --- | --- |
| Take the lower-numbered fork first | circular wait |
| A waiter admits one at a time to pick up both | hold and wait (atomic pick-up) |
| At most n − 1 at the table | circular wait cannot close |

Each remedy was explored exhaustively for four philosophers: no deadlock in any schedule.

---

## In the live kernel

The same `Mutex` and `Semaphore` functions back the live machine, so a lock means the same in both places. There a blocked thread really leaves the CPU, `LOCK_REQUESTED`, `LOCK_ACQUIRED` and `LOCK_RELEASED` appear in the log, and a cycle of waits triggers deadlock detection ([DEADLOCK.md](DEADLOCK.md)). Run *Threads racing on a counter* in IPC & Threads Lab: with a mutex the counter reaches 10, without it 5.

## Assumptions and limits

Sequential consistency; every pseudocode line is atomic; no spurious wake-ups; no priority inheritance. JavaScript threads or Web Workers are not involved.
