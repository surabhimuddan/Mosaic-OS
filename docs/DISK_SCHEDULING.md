# Disk scheduling and I/O

| | |
| --- | --- |
| Algorithms | `src/kernel/io/DiskScheduler.ts`; the lab and the live disk share `pickNext` |
| Devices and interrupts | `src/kernel/io/IOManager.ts` |
| Polling model | `src/kernel/io/PollingModel.ts` |
| Tests | `tests/algorithms/deadlock-disk-files.test.ts` |
| Try it | Disk Lab; Algorithm Battle → *Disk scheduling*; terminal: `disk`, `disk sstf` |

## Why order matters

On a moving-head disk, travelling to the right cylinder dominates. Serving requests in a clever order is an elevator problem. For SSDs seek order hardly matters; there, scheduling is about fairness and merging requests.

time per request = seek (cylinders ÷ speed) + rotation + transfer

In the live machine the head travels 20 cylinders per ms, rounded up, plus a fixed 4 ms service time.

## Conventions used here

Books disagree, so state yours in an exam.

- SCAN and C-SCAN travel to the **physical end** before turning, and that distance counts.
- The return sweep of C-SCAN and C-LOOK **counts**.
- A request at the head's own cylinder is served at once.
- SSTF ties go to the current direction, then to the earlier arrival.
- The head stops at the last request.

## Worked example

Requests 98, 183, 37, 122, 14, 124, 65, 67; head at 53, moving up; cylinders 0–199.

| Algorithm | Path | Total |
| --- | --- | ---: |
| FCFS | 53 98 183 37 122 14 124 65 67 | 640 |
| SSTF | 53 65 67 37 14 98 122 124 183 | **236** |
| SCAN | 53 65 67 98 122 124 183 *199* 37 14 | 331 |
| C-SCAN | 53 65 67 98 122 124 183 *199 0* 14 37 | 382 |
| LOOK | 53 65 67 98 122 124 183 37 14 | 299 |
| C-LOOK | 53 65 67 98 122 124 183 14 37 | 322 |

Moving *down* first, SCAN needs 236 and LOOK 208. The starting direction is part of the question.

---

## The algorithms

**FCFS**: serve in arrival order. *Intuition:* a taxi that takes passengers strictly in order of booking. *Pseudocode:* `next = pending[0]`. O(1) with a queue. Fair, never starves; the head swings wildly. *Mistake:* sorting first.

**SSTF** (shortest seek time first): the closest request next. *Pseudocode:* `next = argmin(|c − head|)`. O(n) per choice. Little travel, but far requests can **starve** while near ones keep arriving. *Mistake:* measuring from the original head position instead of the current one.

**SCAN**: sweep to one end, then back, like a lift that always rides to the top floor. O(n) per choice. No starvation; the middle is visited more regularly than the edges. *Mistake:* turning at the last request, which is LOOK.

**C-SCAN**: sweep one way only, then return to the start. More uniform waiting. *Mistake:* serving requests during the return.

**LOOK / C-LOOK**: as above, but turn at the last request. This is what "elevator" schedulers really do. *Mistake:* adding the distance to the edge.

All use O(n) space for the pending list. The interactive comparison is in Algorithm Battle.

## Measured

Experiment E1 with random requests:

| | Travel (cylinders) | Longest wait (ms) |
| --- | ---: | ---: |
| FCFS | 2655.1 | |
| SSTF | **574.5** | 438.4 |
| LOOK | 597.4 | **368.4** |
| SCAN | 628.3 | |
| C-LOOK | | 465.6 |

SSTF travels least and still keeps somebody waiting longer than LOOK does. Average and worst case are different goals. When requests already arrive in order, all algorithms are equal.

## I/O devices, interrupts and polling

The kernel has three kinds of device:

- `io`: no contention, for textbook "I/O burst" problems;
- `printer`: one FIFO server. Jobs queue, like in a spooler;
- `disk`: one server with a head and a scheduler. Files, paging and `DISK` instructions share it.

A finished request raises an interrupt, and the handler wakes the thread. It becomes READY, not RUNNING.

*Polling and interrupts* compares the two ways to notice completion. With a device that needs 100 µs per unit, a 1 µs status check and a 5 µs interrupt, busy polling uses 100% of the CPU and interrupts 4.8%. If the device delivered every 2 µs, interrupts would cost more than polling, which is why fast network drivers switch to polling under load.

## Assumptions and limits

Linear seek time; one platter side; constant rotational latency; no caching, merging or command queueing. Requests submitted in the same instant are all seen by the scheduler before it chooses.
