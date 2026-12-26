# Limitations

This is a model for learning. Here's where it differs from a real OS.

It's not a bootable kernel, a VM or an emulator, and no machine code runs. System calls, interrupts, processes and disks are data structures in a browser tab. "CPU use" always means the simulated CPU.

## Simplifications

| Area | |
| --- | --- |
| Time | Whole virtual milliseconds. Interrupt handlers and scheduler decisions are free, only context switches and system calls can cost something |
| CPU | Identical cores with one shared ready queue. No affinity, caches or pipelines |
| Programs | Finite lists of instructions without branches. Burst lengths are known exactly, which SJF, SRTF and HRRN take advantage of |
| Processes | `fork` copies registers and the page count, `exec` keeps the page count. No users, groups or sessions |
| Memory | One-level page tables, pages have no contents, global replacement. No prefetching, copy-on-write or mapped files. A reference costs 0 ms unless it faults |
| Sync | Sequentially consistent, every pseudocode line is atomic, no priority inheritance |
| Deadlock | Live detection only looks at mutexes |
| IPC | One channel type for pipes and queues, no end-of-file, no signal handlers, no network |
| Files | 64 KB disk, files are read and written as a whole, metadata uses no blocks, no journal or cache |
| Disk | Linear seeks, constant rotation, one request at a time |

## In the app

- Files can move to other blocks after a reboot, because only paths, contents and the read-only flag are saved.
- Saving takes a fraction of a second. If you reload right after a change, you can lose it.
- The event log only keeps the latest entries, and X-Ray tells you when something is missing. Time travel still works since it recomputes from snapshots.
- Two tabs share the same storage and the last save wins. The app warns you about it.
- On phones, apps are full-screen, some wide tables scroll sideways, and X-Ray hides the cables.
- There's no service worker, so each lab needs the network the first time you open it.

## Not implemented

Real-time scheduling, multilevel page tables in the live machine, sockets, journaling, process groups, load balancing between CPUs. See the [roadmap](ROADMAP.md), some of them are also in [CHALLENGES.md](CHALLENGES.md).

The exam questions are generated in the style of university and GATE papers. They are not official past questions.
