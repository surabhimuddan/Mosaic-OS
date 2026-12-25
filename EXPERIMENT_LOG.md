# Experiment log

Measured results only. Full tables with deviations: [docs/EXPERIMENT_RESULTS.md](docs/EXPERIMENT_RESULTS.md). Raw data: `experiments/results.csv` (34,975 measurements).

## 1. Simulation experiments

Command: `npm run experiments`. Times are *virtual* milliseconds. Seeds start at 1001. Two consecutive runs gave byte-identical files.

| Id | Question | Main result |
| --- | --- | --- |
| A1 | Ten policies, six workloads | One long job ahead of nine short ones: average waiting 67.5 ms under FCFS, 20.5 under RR, 15.2 under SRTF |
| A2 | Round Robin quantum | 1 ms: 48.9% of the CPU goes to switching; 64 ms: 8.1%. Waiting is lowest at 4 ms, response at 1 ms |
| A3 | Switch cost 0 → 8 ms | Turnaround × 3.57 for RR, × 1.64 for FCFS |
| B1 | Reference patterns | Loop of 7 pages in 6 frames: LRU 200 faults of 200, Optimal 39. With locality: LRU 52.0, Clock 59.9, FIFO 65.9 |
| B2 | Number of frames | LRU 144.3 faults with 2 frames, 52.0 with 6, 25.9 with 10 |
| B3 | Belady's anomaly in 10,000 strings | FIFO 0.14%, Clock 0.06%, LRU and Optimal none |
| C1 | Contiguous fits | Refused requests of 200 operations: Best 39.5, Next 40.1, First 40.5, Worst 41.8. Differences are small |
| D1 | Banker's against exhaustive search | 83.2 of 200 states safe; zero disagreements |
| D2 | Detection and recovery | 154.1 of 200 states deadlocked; ending 2.65 of 4.6 involved processes was enough |
| E1 | Disk algorithms | Random requests: FCFS 2655.1 cylinders, SSTF 574.5, LOOK 597.4; longest wait SSTF 438.4 ms, LOOK 368.4 ms |
| F1 | Memory on the whole machine | 8 → 48 frames: 1583.4 → 939.8 ms |
| F2 | Disk latency 1 → 32 ms | 974.9 → 5475.5 ms; CPU use 73.9% → 13.5% |
| F3 | Switch cost on the whole machine | 0 → 8 ms: 752.3 → 2354.0 ms |
| F4 | Multiprogramming | CPU use 41.9% (1 process), 71.8% (4), 55.7% (12): thrashing |
| F5 | Scheduling with real I/O | Average turnaround: SRTF 416.9, FCFS 515.5, MLFQ 540.4, RR 560.9 ms |

### Results that surprised me

- The Belady anomaly is famous but very rare in random strings.
- Best Fit's advantage over First Fit is about one request in 200 operations.
- In F2 the fault *rate* falls when the disk gets slower (44.3% → 33.5%), while the run gets longer. Timing changes which process runs, and so which pages are evicted.
- In F4 the peak is at four processes, although the CPU is not full there. Each additional process costs more in faults than it adds in work.

### Rerun after a correction

The final review found that MLFQ did not demote a burst that ended exactly on its allotment. After the fix, A1 (I/O-bound) and F5 changed for MLFQ only: average waiting 42.19 → 40.68 ms and turnaround 540.89 → 540.38 ms. All tables above and in the report are from the rerun.

## 2. Engine benchmarks

Command: `npm run benchmark`. Real time, on a shared Linux container (Intel Xeon 2.10 GHz, Node 22.24). Your numbers will differ. Raw data: `benchmarks/results.json`.

| Measurement | Result |
| --- | ---: |
| Events per second, trace off | 368,000 |
| Events per second, essential trace | 269,000 |
| Events per second, full trace | 272,000 |
| Events per second, with journal and snapshots | 248,000 |
| One snapshot | 0.32 ms |
| Snapshots kept after 166,534 events | 21 |
| Jump to a point in time | 7.5 ms |
| Build and copy one view for the interface | 0.39 ms |
| LRU over 20,000 references | 69 ms |
| All 1,879 states of four naive philosophers | 85 ms |
| Heap change from event 50,000 to 200,000 | 0.3 MB |

Repeated runs differ by about 10 to 20%, single short operations by more, so the order of the three slower rows should not be interpreted.

Snapshots first copied the program of every process and took 35 ms. Sharing those immutable arrays raised the session from 45,000 to over 230,000 events per second.

## 3. Browser benchmark

Command: `npm run benchmark:browser`. Headless Chromium in the same container. Raw data: `benchmarks/browser-results.json`.

| Situation | Frames per second | 95% of frames within | Worst frame |
| --- | ---: | ---: | ---: |
| Idle desktop | 60 | 16.8 ms | 16.8 ms |
| 12 busy processes and System Monitor, 1× | 60 | 16.7 ms | 16.8 ms |
| The same at 10× | 56 | 33.3 ms | 50.1 ms |
| The same at maximum speed | 52 | 33.4 ms | 100.0 ms |
| X-Ray at maximum speed | 60 | 16.7 ms | 33.4 ms |

An earlier run gave 59 frames per second at maximum speed. This container shares its processors, so single runs differ.

Usable desktop after pressing *Skip*: 0.3 s after navigation. An earlier run gave 2.5 s, because a click on *Skip* that came too early was ignored and the whole boot animation played. That is fixed.
