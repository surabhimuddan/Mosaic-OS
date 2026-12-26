# Disk scheduling and I/O

- Algorithms: `src/kernel/io/DiskScheduler.ts`, the lab and the live disk share `pickNext`
- Devices and interrupts: `src/kernel/io/IOManager.ts`
- Polling: `src/kernel/io/PollingModel.ts`
- Tests: `tests/algorithms/deadlock-disk-files.test.ts`
- Try it: Disk Lab, Algorithm Battle → *Disk scheduling*, or `disk` and `disk sstf` in the terminal

On a disk with a moving head, most of the time goes into getting to the right cylinder. So the order of the requests matters, a bit like with an elevator. On SSDs it hardly does.

time per request = seek (cylinders ÷ speed) + rotation + transfer

In the live machine the head moves 20 cylinders per ms, rounded up, plus a fixed 4 ms.

## Conventions

Books disagree on these, so say which ones you use in an exam.

- SCAN and C-SCAN go to the **physical end** before turning, and that distance counts.
- The way back in C-SCAN and C-LOOK **counts**.
- A request at the head's own cylinder is served right away.
- SSTF ties: current direction first, then the earlier request.
- The head stops at the last request.

## Example

Requests 98, 183, 37, 122, 14, 124, 65, 67. Head at 53 moving up, cylinders 0–199.

| Algorithm | Path | Total |
| --- | --- | ---: |
| FCFS | 53 98 183 37 122 14 124 65 67 | 640 |
| SSTF | 53 65 67 37 14 98 122 124 183 | **236** |
| SCAN | 53 65 67 98 122 124 183 *199* 37 14 | 331 |
| C-SCAN | 53 65 67 98 122 124 183 *199 0* 14 37 | 382 |
| LOOK | 53 65 67 98 122 124 183 37 14 | 299 |
| C-LOOK | 53 65 67 98 122 124 183 14 37 | 322 |

If the head moves *down* first, SCAN needs 236 and LOOK 208, so the direction is part of the question.

## The algorithms

**FCFS** serves requests in the order they came in. Fair, nobody starves, and the head jumps all over the place.

**SSTF** always goes to the closest request, measured from where the head is *now*. Little movement, but far away requests can starve while close ones keep coming.

**SCAN** goes all the way to one end and then back, like a lift that always rides to the top floor. Nobody starves, but the middle gets visited more regularly than the edges. If you turn at the last request, that's LOOK.

**C-SCAN** only serves requests in one direction and then goes back to the start. Waiting times are more even. Nothing is served on the way back.

**LOOK and C-LOOK** turn at the last request instead of the edge. This is what real "elevator" schedulers do.

FCFS is O(1), the others O(n) per pick.

## Measured

Experiment E1 with random requests:

| | Travel (cylinders) | Longest wait (ms) |
| --- | ---: | ---: |
| FCFS | 2655.1 | |
| SSTF | **574.5** | 438.4 |
| LOOK | 597.4 | **368.4** |
| SCAN | 628.3 | |
| C-LOOK | | 465.6 |

SSTF moves the least and still makes someone wait longer than LOOK does. If the requests already arrive in order, all of them are equal.

## Devices, interrupts and polling

There are three kinds of device:

- `io`: requests overlap freely, for textbook "I/O burst" problems
- `printer`: one FIFO server, jobs queue up like in a spooler
- `disk`: one head with a scheduler, shared by files, paging and `DISK` instructions

A finished request raises an interrupt and the handler wakes the thread. It becomes READY, not RUNNING.

*Polling and interrupts* compares two ways to notice that a device is done. With 100 µs per unit, 1 µs per status check and 5 µs per interrupt, busy polling uses 100% of the CPU and interrupts 4.8%. If the device delivered every 2 µs, interrupts would cost more, which is why fast network drivers switch to polling under load.

## Limits

Linear seek time, one platter side, constant rotational latency, no caching, merging or command queueing. Requests from the same instant are all visible to the scheduler before it picks.
