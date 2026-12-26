# Limitations and simulation assumptions

MOSAIC OS is a teaching model. This page lists where it differs from a real operating system, so that you can answer honestly when somebody asks.

## What it is not

- It is not a bootable kernel, a virtual machine or an emulator. No machine code runs.
- System calls, interrupts, processes and disks are data structures in a browser tab.
- It does not measure or influence your computer. "CPU use" is the *simulated* CPU's.

## Assumptions by subsystem

| Area | Assumption |
| --- | --- |
| Time | Integer virtual milliseconds. Interrupt handlers and scheduler decisions take no time; only the configured switch and system call costs do |
| CPU | Identical cores, one shared ready queue, no affinity, caches or pipelines |
| Programs | Finite instruction lists without branches. Bursts are known exactly, which SJF, SRTF and HRRN exploit |
| Processes | `fork` copies registers and page count, `exec` keeps the page count; no users, groups or sessions |
| Memory | One-level page tables, no page contents, global replacement, no prefetching, copy-on-write or memory-mapped files. A reference costs 0 ms unless it faults |
| Synchronization | Sequential consistency; atomic pseudocode lines; no priority inheritance |
| Deadlock | Live detection covers mutexes only |
| IPC | One channel type for pipes and queues; no end-of-file; no signal handlers; no network |
| Files | 64 KB virtual disk; whole-file reads and writes; metadata occupies no blocks; no journal or cache |
| Disk | Linear seeks, constant rotation, one request at a time |

## Known limitations of the application

- Block positions of files may change after a reboot, because the stored image contains paths, contents and the read-only flag, but no blocks.
- Storing a file takes a fraction of a second. Reloading the page within that moment can lose the last change.
- The event log keeps the most recent entries. Older ones are dropped, and X-Ray then says so. Time travel still works, because it recomputes from snapshots.
- Two browser tabs share one storage; the last save wins. The app says so when it notices a second tab.
- On narrow phones apps are full-screen and some wide tables scroll sideways inside their panel.
- In X-Ray the cables from windows to processes are hidden on small screens.
- The first load downloads about 250 KB (compressed) of JavaScript and the fonts. There is no service worker, so the app needs the network for its first visit to each lab.

## Not implemented

Real-time scheduling, multilevel page tables in the live machine, sockets, a journaling file system, process groups, load balancing across per-CPU queues. They are listed in [ROADMAP.md](ROADMAP.md), and several are exercises in [CHALLENGES.md](CHALLENGES.md).

## Claims about exams

Exam Mode generates original problems in the style of university and GATE questions. None is an official past question.
