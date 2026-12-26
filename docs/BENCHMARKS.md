# Benchmarks

Real time, measured in a shared Linux container (Intel Xeon 2.10 GHz, Node 22.24). Your numbers will be different.

## Engine

`npm run benchmark`, raw data in `benchmarks/results.json`.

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

Runs differ by about 10 to 20%, so don't read anything into the order of the three slower rows.

Snapshots used to copy the program of every process, which took 35 ms. Sharing those arrays took the session from 45,000 to over 230,000 events per second.

## Browser

`npm run benchmark:browser`, headless Chromium in the same container. Raw data in `benchmarks/browser-results.json`.

| Situation | Frames per second | 95% of frames within | Worst frame |
| --- | ---: | ---: | ---: |
| Idle desktop | 60 | 16.8 ms | 16.8 ms |
| 12 busy processes and System Monitor, 1× | 60 | 16.7 ms | 16.8 ms |
| The same at 10× | 56 | 33.3 ms | 50.1 ms |
| The same at maximum speed | 52 | 33.4 ms | 100.0 ms |
| X-Ray at maximum speed | 60 | 16.7 ms | 33.4 ms |

With *Skip*, the desktop is usable about 0.3 s after opening the page. Without it the start screen stays for 3 seconds on purpose.

## Highlights from the experiments

`npm run experiments` runs 15 seeded experiments (34,975 measurements, all in virtual time). Everything is in [EXPERIMENT_RESULTS.md](EXPERIMENT_RESULTS.md), these are the ones I found interesting:

- One long job ahead of nine short ones: 67.5 ms average waiting with FCFS, 15.2 with SRTF.
- Looping over 7 pages in 6 frames, LRU misses *every* time (200 of 200). Optimal misses 39.
- CPU use peaks at 4 processes (71.8%) and drops to 55.7% at 12. That's thrashing.
- Belady's anomaly is famous but rare: 0.14% of 10,000 random strings with FIFO.
- Best Fit beats First Fit by about one request in 200. Basically nothing.
- SSTF moves the head least, but LOOK has the shorter worst wait.
- With a slower disk the fault *rate* goes down (44.3% → 33.5%) while the run takes longer. Timing changes which process runs, and so which pages get evicted.
