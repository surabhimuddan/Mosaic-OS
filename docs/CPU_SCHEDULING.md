# CPU scheduling

| | |
| --- | --- |
| Policies | `src/kernel/scheduling/`, one file each, registered in `index.ts` |
| Mechanism | `src/kernel/scheduling/CpuManager.ts` |
| Headless runner | `src/kernel/scheduling/CpuLab.ts` |
| Metrics | `src/kernel/metrics/MetricsCollector.ts` |
| Tests | `tests/algorithms/scheduling.test.ts`, checked against the independent `tests/algorithms/reference-scheduler.ts` |
| Try it | Scheduler Lab, Algorithm Battle → *CPU scheduling*, terminal: `scheduler srtf`, `quantum 2` |

## Policy and mechanism are separate

A policy is one small object (`SchedulerPolicy` in `src/kernel/scheduling/Scheduler.ts`):

- `key(candidate)` returns numbers to compare; the smallest wins. **This ordering is the policy.**
- `beats(ready, running)` says whether a ready thread may take the CPU.
- `quantum(level)` gives the time slice, or null.

The mechanism (switching, timers, accounting, Gantt segments) is shared by all ten. The scheduler event runs once per instant:

```text
schedule():
    for each idle CPU: dispatch the ready thread with the smallest key
    if the policy is preemptive:
        while the best ready thread beats the weakest running thread:
            preempt it and dispatch the ready thread
```

Selection is O(n) in the ready threads, storage O(n).

## Definitions

For one process, all in virtual ms:

- turnaround = completion − arrival
- waiting = time spent in READY = turnaround − CPU − blocked − suspended
- response = first dispatch − arrival
- utilization = busy core time / (elapsed × cores); switching is reported separately as overhead

## The worked example used below

| Process | Arrival | Burst | Priority (1 = most important) | Queue class |
| --- | ---: | ---: | ---: | ---: |
| P1 | 0 | 8 | 3 | 0 |
| P2 | 1 | 4 | 1 | 1 |
| P3 | 2 | 9 | 4 | 0 |
| P4 | 3 | 5 | 2 | 1 |

No switch cost. Every chart below is output of the engine.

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

Notice that Round Robin has the worst waiting *and* the best response. Those are different goals.

---

## First Come First Served

- **Intuition:** a queue at a counter. **Relevance:** batch systems; also the bottom level of many multilevel queues.
- **Steps:** take the thread that entered the ready queue first; run it until it blocks or ends.
- **Pseudocode:** `next = argmin(readyOrder)`
- **Code:** `src/kernel/scheduling/FCFS.ts`
- **Advantages:** simple, no starvation, few switches. **Disadvantages:** the *convoy effect*, in which short jobs wait behind a long one. In experiment A1's convoy workload FCFS averages 67.5 ms of waiting, SRTF 15.2.
- **Common mistake:** ordering by arrival time after I/O. A thread that comes back from I/O goes to the *end* of the queue.

## Shortest Job First

- **Intuition:** let the person with one item go first. **Relevance:** optimal average waiting when all jobs arrive together, so it is the yardstick for non-preemptive policies.
- **Steps:** when the CPU is free, compare the *next CPU burst* of every ready thread; take the shortest.
- **Pseudocode:** `next = argmin(burst, arrival, tid)`
- **Code:** `src/kernel/scheduling/SJF.ts`
- **Advantages:** low average waiting. **Disadvantages:** long jobs can starve; burst lengths are unknown in reality.
- **Common mistake:** considering jobs that have not arrived yet.

The simulator knows the exact burst. A real system must predict it, usually with τₙ₊₁ = α·tₙ + (1 − α)·τₙ.

## Shortest Remaining Time First

- **Intuition:** SJF that changes its mind. **Relevance:** the lower bound on mean waiting time for one CPU.
- **Steps:** as SJF, but also on every arrival or wake-up: if the newcomer needs less time than what the running thread has *left*, switch.
- **Pseudocode:** `beats = ready.remaining < running.remaining` (strict: a tie does not preempt)
- **Code:** `src/kernel/scheduling/SRTF.ts`
- **Advantages:** best average waiting. **Disadvantages:** more switches, starvation, needs predictions.
- **Common mistake:** comparing the newcomer with the running job's original burst.
- **Convention here:** "remaining" means the CPU time left before the next I/O, not in the whole program.

## Round Robin

- **Intuition:** everybody gets a short turn. **Relevance:** the base of time-sharing.
- **Steps:** run the head of the queue for at most `quantum` ms; if it is not finished, put it at the tail.
- **Pseudocode:** `next = argmin(readyOrder)`; on quantum expiry `readyOrder = new ticket`
- **Code:** `src/kernel/scheduling/RoundRobin.ts`; the timer is in `CpuManager.onQuantum`
- **Advantages:** fair, response bounded by (n − 1)(q + s). **Disadvantages:** higher turnaround; a small quantum wastes time on switches.
- **Numbers:** in experiment A2 (switch cost 1 ms) a 1 ms quantum spends 48.9% of the CPU on switching and a 64 ms quantum 8.1%. With q at least as long as the longest burst, RR *is* FCFS: q ≥ 9 gives 8.75 above.
- **Common mistake:** the order when an arrival and a quantum expiry coincide. Here the arrival goes first.

## Priority scheduling, with and without preemption

- **Intuition:** the emergency room. **Relevance:** every real-time and desktop kernel has priorities.
- **Steps:** pick the best priority; ties go to the earlier arrival. The preemptive form also checks on arrival.
- **Pseudocode:** `next = argmin(rank(priority), arrival, tid)`
- **Code:** `src/kernel/scheduling/Priority.ts`. `priorityOrder` selects whether a lower or a higher number wins; the default is lower.
- **Advantages:** urgent work first. **Disadvantages:** starvation of low priorities; priority inversion with locks (not corrected here).
- **Common mistake:** not stating which direction the numbers go.

## Priority with aging

- **Intuition:** the longer you wait, the more important you become.
- **Steps:** effective rank = rank − ⌊waited / agingInterval⌋. Re-evaluate every interval.
- **Code:** `agedRank` in `src/kernel/scheduling/Priority.ts`; the tick is `CpuManager.onAgingTick`
- **Advantages:** starvation becomes impossible for a finite set of priorities. **Disadvantages:** more preemptions, one more parameter.
- **Subtle point:** a thread keeps its credit until it leaves the CPU. Without that, it would be preempted in the very instant it was chosen.

## Highest Response Ratio Next

- **Intuition:** SJF with a conscience. **Steps:** pick the largest (waited + burst) / burst; no preemption.
- **Worked step:** at time 8 the ratios are P2 (7 + 4)/4 = 2.75, P3 (6 + 9)/9 ≈ 1.67, P4 (5 + 5)/5 = 2. P2 runs.
- **Code:** `src/kernel/scheduling/HRRN.ts`
- **Advantages:** favours short jobs, never starves. **Disadvantages:** needs burst lengths and recomputes on each decision.
- **Common mistake:** using the total burst after I/O. The ratio uses the *current* burst and the *current* wait.

## Multilevel queue

- **Intuition:** separate lines for first class and economy. **Steps:** fixed class per process; a higher class always preempts; Round Robin within a class using that level's quantum (0 means FCFS).
- **Code:** `src/kernel/scheduling/MultilevelQueue.ts`
- **Advantages:** strong separation, cheap decisions. **Disadvantages:** lower classes can starve, and a wrong classification is permanent.
- **Common mistake:** letting a class-1 process finish its slice after a class-0 arrival. It is preempted at once.

## Multilevel feedback queue

- **Intuition:** the scheduler learns who is interactive by watching. **Steps:** start at level 0; a thread that uses up its level's allotment drops one level; optionally boost everyone back every `boostInterval`.
- **Code:** `src/kernel/scheduling/MLFQ.ts`; demotion in `CpuManager.onQuantum`, boost in `CpuManager.onBoost`
- **Advantages:** approximates SRTF without knowing the future; good response. **Disadvantages:** many parameters; long jobs starve without the boost.
- **Subtle point:** the used part of the allotment is remembered when a thread blocks. Otherwise a program could stay on top by sleeping just before its slice ends. Blocking exactly at the end counts as using it up.

## Complexity summary

| Policy | Decision | Extra state per thread |
| --- | --- | --- |
| All ten, as implemented | O(n) scan | O(1) |
| FCFS, RR, MLQ, MLFQ with linked lists | O(1) | O(1) |
| SJF, SRTF, priority with a heap | O(log n) | O(1) |
| HRRN, aging | O(n): ratios change with time | O(1) |

## Interactive experiments

1. Scheduler Lab → load the convoy example, compare FCFS with SRTF.
2. Raise the switch cost to 2 ms and reduce the quantum to 1. Watch utilization.
3. Click any Gantt bar: the panel lists every candidate the policy compared.
4. Challenges → *Find the best quantum*.

## Assumptions and limits

All cores share one ready queue; there is no affinity and no load balancing. Priorities are static except for aging and MLFQ levels. Real-time policies (EDF, RMS) are exercises in [CHALLENGES.md](CHALLENGES.md).
