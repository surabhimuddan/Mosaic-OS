# CPU scheduling

- Policies: `src/kernel/scheduling/`, one file each, registered in `index.ts`
- Mechanism: `src/kernel/scheduling/CpuManager.ts`
- Runner for the labs: `src/kernel/scheduling/CpuLab.ts`
- Metrics: `src/kernel/metrics/MetricsCollector.ts`
- Tests: `tests/algorithms/scheduling.test.ts`, compared with `tests/algorithms/reference-scheduler.ts`
- Try it: Scheduler Lab, Algorithm Battle → *CPU scheduling*, or `scheduler srtf` and `quantum 2` in the terminal

## Policy vs. mechanism

A policy is a small object (`SchedulerPolicy` in `src/kernel/scheduling/Scheduler.ts`):

- `key(candidate)` returns the numbers to compare. Smallest wins, and that ordering basically *is* the policy.
- `beats(ready, running)` says whether a ready thread may take the CPU.
- `quantum(level)` is the time slice, or null.

Switching, timers, accounting and Gantt bars are the mechanism, shared by all ten policies. The scheduler runs once per instant:

```text
schedule():
    for each idle CPU: dispatch the ready thread with the smallest key
    if the policy is preemptive:
        while the best ready thread beats the weakest running thread:
            preempt it and dispatch the ready thread
```

Picking a thread is O(n) in the number of ready threads.

## Definitions

Per process, in virtual ms:

- turnaround = completion − arrival
- waiting = time spent in READY = turnaround − CPU − blocked − suspended
- response = first dispatch − arrival
- utilization = busy core time / (elapsed × cores). Switching is counted separately as overhead.

## Example

| Process | Arrival | Burst | Priority (1 = most important) | Queue class |
| --- | ---: | ---: | ---: | ---: |
| P1 | 0 | 8 | 3 | 0 |
| P2 | 1 | 4 | 1 | 1 |
| P3 | 2 | 9 | 4 | 0 |
| P4 | 3 | 5 | 2 | 1 |

No switch cost. The charts below are what the engine produced.

| Policy | Gantt chart | Avg waiting | Avg turnaround | Avg response |
| --- | --- | ---: | ---: | ---: |
| FCFS | P1 0–8, P2 –12, P3 –21, P4 –26 | 8.75 | 15.25 | 8.75 |
| SJF | P1 0–8, P2 –12, P4 –17, P3 –26 | 7.75 | 14.25 | 7.75 |
| SRTF | P1 0–1, P2 –5, P4 –10, P1 –17, P3 –26 | **6.5** | **13** | 4.25 |
| RR, q = 3 | P1 P2 P3 P4 P1 P2 P3 P4 P1 P3, ends 26 | 13.5 | 20 | **3** |
| Priority | P1 0–8, P2 –12, P4 –17, P3 –26 | 7.75 | 14.25 | 7.75 |
| Priority, preemptive | P1 0–1, P2 –5, P4 –10, P1 –17, P3 –26 | 6.5 | 13 | 4.25 |
| HRRN | P1 0–8, P2 –12, P4 –17, P3 –26 | 7.75 | 14.25 | 7.75 |
| MLQ (4, 8, FCFS) | P1 0–4, P3 –8, P1 –12, P3 –17, P2 –21, P4 –26 | 11 | 17.5 | 9 |
| MLFQ (4, 8, FCFS) | P1 0–4, P2 –8, P3 –12, P4 –16, P1 –20, P3 –25, P4 –26 | 11.75 | 18.25 | 4.5 |

Round Robin has the worst waiting time *and* the best response time. You can't optimise for both.

## FCFS

A queue at a counter: whoever entered the ready queue first runs until they block or finish (`src/kernel/scheduling/FCFS.ts`).

Simple, nobody starves, few switches. The problem is the *convoy effect*, where short jobs get stuck behind a long one. In the convoy workload of experiment A1, FCFS waits 67.5 ms on average and SRTF 15.2.

Watch out: after I/O a thread goes to the *end* of the queue. Don't sort by the original arrival time.

## SJF

When the CPU is free, pick the thread with the shortest *next CPU burst*. Ties go to the earlier arrival, then the lower thread id (`src/kernel/scheduling/SJF.ts`).

If all jobs arrive together, nothing gives a lower average waiting time. Long jobs can starve though, and a real system doesn't know the burst lengths. It has to guess, usually with τₙ₊₁ = α·tₙ + (1 − α)·τₙ. The simulator just knows.

The usual mistake is considering jobs that haven't arrived yet.

## SRTF

SJF with preemption. If a new thread needs less time than the running one has *left*, it takes over. A tie doesn't preempt (`src/kernel/scheduling/SRTF.ts`).

It has the best average waiting time on one CPU. In return you get more switches, possible starvation, and the same guessing problem.

Compare with the *remaining* time, not the original burst. "Remaining" here means until the next I/O, not the whole program.

## Round Robin

Everyone gets a turn of at most `quantum` ms and then goes to the back of the queue (`src/kernel/scheduling/RoundRobin.ts`, the timer is `CpuManager.onQuantum`).

It's fair, and the response time is at most (n − 1)(q + s). Turnaround gets worse, and a small quantum wastes time on switches: in experiment A2 (1 ms per switch), a quantum of 1 ms spends 48.9% of the CPU on switching, 64 ms only 8.1%. Once the quantum is as long as the longest burst, RR *is* FCFS. In the example that's q ≥ 9, which gives 8.75.

Books disagree on what happens when an arrival and the end of a quantum coincide. Here the arrival goes first.

## Priority

Like an emergency room: best priority first, ties go to the earlier arrival. The preemptive version also checks when something arrives (`src/kernel/scheduling/Priority.ts`). `priorityOrder` decides whether low or high numbers win, the default is low. In an exam, always say which one you use.

Low priorities can starve, and with locks you can get priority inversion, which isn't fixed here.

### Aging

The longer a thread waits, the better its rank: rank − ⌊waited / agingInterval⌋, checked every interval (`agedRank`, the tick is `CpuManager.onAgingTick`). Nobody starves any more, at the price of more preemptions and one more parameter.

One detail that's easy to miss: a thread has to keep its credit until it leaves the CPU. Otherwise it gets preempted in the same instant it was picked.

## HRRN

Picks the largest (waited + burst) / burst, no preemption (`src/kernel/scheduling/HRRN.ts`). Short jobs are preferred, but waiting raises the ratio, so nobody starves.

At time 8 in the example: P2 (7 + 4)/4 = 2.75, P3 (6 + 9)/9 ≈ 1.67, P4 (5 + 5)/5 = 2. P2 runs.

After I/O, use the *current* burst and the *current* wait, not the totals.

## Multilevel queue

Separate lines, like first class and economy. Every process has a fixed class and a higher class always preempts a lower one, immediately, even in the middle of a slice. Inside a class it's Round Robin with that level's quantum, 0 means FCFS (`src/kernel/scheduling/MultilevelQueue.ts`).

Cheap and strict. Lower classes can starve, and a process in the wrong class stays there.

## MLFQ

The scheduler finds out who's interactive by watching. Everyone starts at level 0, and using up a level's whole slice moves you down one. Optionally everyone gets moved back up every `boostInterval` (`src/kernel/scheduling/MLFQ.ts`, `CpuManager.onQuantum`, `CpuManager.onBoost`).

Gets close to SRTF without knowing the future. Lots of parameters though, and long jobs starve without the boost.

The used part of a slice is remembered when a thread blocks. Otherwise a program could stay at the top by sleeping just before its slice ends. Blocking exactly at the end counts as using it up.

## Complexity

| Policy | Decision | Extra state per thread |
| --- | --- | --- |
| All ten, as implemented | O(n) scan | O(1) |
| FCFS, RR, MLQ, MLFQ with linked lists | O(1) | O(1) |
| SJF, SRTF, priority with a heap | O(log n) | O(1) |
| HRRN, aging | O(n): ratios change with time | O(1) |

## Experiments

1. Scheduler Lab → load the convoy example, compare FCFS with SRTF.
2. Set the switch cost to 2 ms and the quantum to 1. Watch utilization.
3. Click a Gantt bar to see every candidate the policy compared.
4. Challenges → *Find the best quantum*.

## Limits

All cores share one ready queue, with no affinity or load balancing. Priorities only change through aging and MLFQ levels. EDF and RMS are exercises in [CHALLENGES.md](CHALLENGES.md).
