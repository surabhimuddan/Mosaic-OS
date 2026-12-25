# Interview preparation

Seventy questions an interviewer could ask about this project, with answers based on the code. Say them in your own words. An answer you can *show* in the app is worth more than one you recite, so each section names a demo.

> Be honest about authorship. This repository was built with an AI assistant. Before you present it, change things in it (see [CHALLENGES.md](CHALLENGES.md)) until you can defend every decision and point to work of your own.

**Two-minute pitch.** "MOSAIC OS is an operating system simulator that runs in the browser. A discrete-event kernel in a Web Worker simulates processes, scheduling, paging, synchronization, files and a disk. The desktop on top is a real interface whose windows are bound to simulated processes, so you can lift it and see what the kernel did. Everything is deterministic: a run is a seed plus a journal of commands, which gives time travel, branching and replay. The algorithms are checked against textbook answers, against a second independent implementation, and by fuzzing with invariants."

---

## Processes and threads (demo: Task Manager, X-Ray)

**1. What is a process?**
A program in execution together with what the kernel tracks for it: identity, address space, open files, accounting. In the code it is a `Process` record plus its threads and a page table.

**2. Process versus program?**
A program is passive: here, an array of instructions. Two processes can run the same program with different program counters, registers and memory. Open two terminals and compare their PIDs.

**3. What is a PCB, and what is in yours?**
The kernel's record of a process. Mine is split: `Process` has PID, parent, priority, open files and page count. `Thread` has state, program counter, registers, slice used and timing. The split exists because threads of one process share the first part and not the second.

**4. Walk me through the states.**
NEW, READY, RUNNING, WAITING, TERMINATED, and two suspended states. A table lists the legal transitions, and any other throws. A woken process goes to READY, never straight to RUNNING.

**5. Why can a process not go from WAITING to RUNNING?**
Because the scheduler decides who runs. The event only makes it eligible, and something more urgent may be ready.

**6. Why is context switching expensive?**
Directly: registers must be saved and loaded, and no user work happens. Indirectly: caches and the TLB are cold afterwards, which is often worse. I charge a configurable direct cost and flush the TLB when the process changes. With a 1 ms quantum and 1 ms switches the simulated CPU spends 48.9% of its time switching.

**7. Is every dispatch a context switch?**
No. If the same thread continues, nothing has to be loaded, so I charge nothing.

**8. Threads versus processes?**
Threads share the address space, open files and page table, and each has its own stack, registers and program counter. Switching between threads of a process keeps the TLB. A fault in one ends all.

**9. Concurrency versus parallelism?**
Concurrency is overlapping progress, possible on one core by interleaving. Parallelism is running at the same instant and needs several cores. Set `cores` to 1 or 2 in the Scheduler Lab, and the Gantt chart shows the difference.

**10. What does fork return?**
The child's PID in the parent, 0 in the child, "ˆ’1 on failure. Three forks in a row make 8 processes.

**11. What is a zombie? An orphan?**
A zombie has exited but its parent has not collected the status; only a table entry remains. An orphan's parent has exited; `init` adopts it.

**12. Mode switch versus context switch?**
A system call switches mode: same process, same address space. A context switch changes which thread runs. A call that blocks causes both.

## Scheduling (demo: Scheduler Lab)

**13. How does Round Robin work, and in your code?**
FIFO queue plus a timer. The policy file is about ten lines: order by queue ticket, quantum from the configuration. The timer is an event; when it fires, the thread gets a new ticket at the tail.

**14. How do you choose the quantum?**
Longer than most interactive bursts, much longer than a switch. Too small wastes time on switching; too large becomes FCFS. In my experiment average waiting was lowest at 4 ms and response at 1 ms, for that workload.

**15. Why does a small quantum create overhead?**
Overhead per slice is about s / (q + s). With q = s it approaches one half.

**16. What is the convoy effect?**
Short jobs stuck behind a long one under FCFS. In my convoy workload the average wait was 67.5 ms under FCFS and 15.2 under SRTF.

**17. Is SJF optimal?**
For average waiting time, non-preemptive, with all jobs available at the start: yes, by an exchange argument. Swapping a longer job behind a shorter one never increases the sum. With arrivals over time, SRTF is optimal.

**18. How would a real system know the burst length?**
It predicts it, for example with an exponential average of past bursts. My simulator knows it exactly, which I list as an idealisation.

**19. What is starvation?**
A ready process that never gets the CPU because others are always preferred. It differs from deadlock: the system makes progress, this process does not.

**20. What is aging, and what went wrong when you built it?**
Priority improves with waiting time. The subtle part: if the credit disappears the moment the process is dispatched, it is preempted in the same instant. So it keeps its credit until it leaves the CPU.

**21. How does MLFQ work?**
Start at the top level; use up the allotment and drop one level; optionally boost everyone periodically. It learns who is interactive without being told.

**22. How can a program cheat MLFQ?**
By giving up the CPU just before its slice ends. I remember the used part of the allotment across blocks, so the trick fails.

**23. HRRN in one sentence?**
Pick the largest (waiting + burst) / burst, so short jobs are preferred but waiting raises everyone's ratio, and nobody starves.

**24. Preemptive versus non-preemptive?**
Whether a running process can lose the CPU without giving it up. Preemption improves response and costs switches, and it creates race conditions in shared data.

**25. Turnaround, waiting, response?**
Completion "ˆ’ arrival; time in READY; first dispatch "ˆ’ arrival. I measure waiting directly by accumulating READY time, and an invariant checks that the parts add up to turnaround.

**26. What does multicore change?**
One queue is simple and balances itself, but it is a contention point and threads migrate. Per-core queues scale but need balancing. I use one shared queue, and per-core queues are on the roadmap.

**27. How would you add EDF?**
A deadline field and a policy whose key is the absolute deadline, with `beats` comparing deadlines. Then a metric for misses.

## Synchronization (demo: Sync Lab)

**28. What is a race condition?**
The result depends on the interleaving of unsynchronized accesses, at least one a write. Two increments of three steps have 20 interleavings; 18 give the wrong answer. My tool counts them.

**29. Are your races random?**
No. The schedule is chosen by you or by a fixed rule, so a failure can be repeated. Random races are what make real ones hard to debug.

**30. What must a critical-section solution guarantee?**
Mutual exclusion, progress, bounded waiting.

**31. Why does Peterson work, and why is it not used?**
`turn` can only have one value, so two waiting threads cannot both stay out or both go in. Real CPUs reorder stores and loads, so without memory fences it fails. My VM assumes sequential consistency.

**32. Semaphore versus mutex?**
A mutex has an owner and protects data. A semaphore is a counter that any thread may signal, so it can also express order or count resources.

**33. Why does the order of waits matter in producer""“consumer?**
If the consumer holds the mutex and then waits for an item, the producer cannot get in to add one. My explorer finds that deadlock in four steps.

**34. Mesa versus Hoare monitors?**
With Mesa semantics a signalled thread re-enters later, so it must re-check its condition in a loop. That is what Java and pthreads do, and what I model.

**35. Livelock versus deadlock?**
In deadlock nobody can move. In livelock threads run but never get anywhere, like Peterson without `turn`. I detect it as states from which no terminal state can be reached.

**36. How do you prove the absence of a race?**
By visiting all reachable states, for a small fixed program. It is a bounded proof: it says nothing about larger instances.

**37. Spinlock or blocking lock?**
Spin when the wait is shorter than two context switches and another core holds the lock. Otherwise block.

## Deadlock (demo: Deadlock Lab)

**38. The four conditions?**
Mutual exclusion, hold and wait, no preemption, circular wait. All are necessary.

**39. Unsafe versus deadlocked?**
Unsafe means that some future requests could lead to deadlock and no order guarantees completion. Processes may ask for less than their maximum and finish anyway.

**40. Explain Banker's algorithm.**
Pretend to grant. Then look for an order in which everyone can receive their maximum and return everything. If there is one, grant; otherwise make the process wait.

**41. Its complexity, and why is it not used?**
O(mÂ·nÂ²) per request. Processes rarely know their maximum, and their number changes.

**42. Does a cycle always mean deadlock?**
Only when each resource in it has one instance. With several, another holder may release one. The Resource graph tab has that example.

**43. How does your live kernel detect deadlock?**
When a thread blocks on a mutex, it runs a depth-first search from that thread in the wait-for graph. A new cycle must contain the new edge, so starting there is enough.

**44. How do you pick a victim?**
The process in the cycle with the least CPU time, because it loses the least work. Other criteria are priority, resources held, and how often it was already the victim.

## Memory (demo: Memory Lab)

**45. Paging versus segmentation?**
Pages have a fixed size, are invisible to the programmer and leave no external fragmentation. Segments have varying sizes, follow the program's structure and make protection natural, but fragment memory.

**46. Internal versus external fragmentation?**
Internal is waste inside an allocated block. External is free memory split into pieces that are too small. Paging has the first, contiguous allocation the second.

**47. What is a TLB, and what is the effective access time?**
A small cache of translations. EAT = h(t + m) + (1 "ˆ’ h)(t + 2m). With 10 ns, 100 ns and 80%: 130 ns.

**48. TLB miss versus page fault?**
A miss means the translation is not cached; the table in memory usually has it. A fault means that the page itself is not in memory.

**49. Walk through a page fault in your kernel.**
The thread blocks, a free frame is taken or a victim chosen, a dirty victim is written back, the page is read, the table updated, the thread becomes ready, and the *same* instruction runs again.

**50. What does pinning solve?**
After a page arrives, its thread is only READY. Another process could take the frame before it runs, and vice versa, forever. The page stays pinned until the retry.

**51. Why can FIFO show Belady's anomaly?**
Its set of pages with n frames is not always a subset of the set with n + 1. LRU and Optimal have that stack property, so they cannot. In 10,000 random strings I found it in 0.14%.

**52. Why is Optimal impractical?**
It needs the future. I offer it in the lab as a lower bound and exclude it from the live kernel.

**53. When is LRU bad?**
Loops slightly larger than memory: every page is evicted just before it is needed. Seven pages in six frames gave 200 faults in 200 references; Optimal had 39.

**54. How do real systems approximate LRU?**
With a reference bit and a clock hand. My Clock and Second Chance give identical victims, which is a test.

**55. What is thrashing, and how do you stop it?**
Working sets no longer fit, so processes mostly wait for pages. CPU use fell from 71.8% with 4 processes to 55.7% with 12. Reduce the number of processes or add memory; admitting more makes it worse.

**56. First, best or worst fit?**
In my test nearly equal: 39.5 to 41.8 refused requests. First Fit looks at fewer holes. Theory gives no universal winner.

## Files, disk, IPC (demo: Files with X-Ray, Disk Lab)

**57. Contiguous, linked, indexed?**
Reading block i costs 1, i + 1 and 2 reads. Contiguous fragments; linked is slow for random access; indexed pays for an index block.

**58. What is in an inode, and what is not?**
Size, times, permissions and block locations. Not the name: that is in the directory, which is what makes hard links possible.

**59. Why can SSTF starve requests?**
New requests near the head keep winning over an old one far away. SCAN and LOOK pass every cylinder in bounded time.

**60. SCAN versus LOOK?**
SCAN goes to the physical end, LOOK turns at the last request. On the standard example 331 versus 299 cylinders.

**61. Polling versus interrupts?**
Polling burns CPU but reacts fast; interrupts cost a fixed amount per event. For slow devices interrupts win; at very high rates polling does.

**62. Shared memory versus message passing?**
Shared memory avoids copies but needs explicit synchronization. For four tiny values my shared version made 16 system calls and message passing 8, so "shared memory is faster" depends on size.

## Design of the simulator (demo: Kernel Inspector)

**63. Why discrete-event simulation?**
State changes only at events, so I can jump between them. Timing is exact and independent of a tick size, and idle time costs nothing.

**64. Why a Web Worker?**
So that a heavy simulation cannot freeze the interface. It also forces a clean boundary: only messages cross it. It is unrelated to the simulated threads.

**65. How do you guarantee reproducibility?**
Integer time, a total order of events (time, priority, sequence), a seeded generator inside the state, and all outside influence through journaled commands. A hash of the final state is compared after replay.

**66. How does time travel work?**
Clone the nearest earlier snapshot and replay. When 24 snapshots are exceeded, every other one is dropped and the interval doubles, so memory is bounded and a seek takes a few milliseconds.

**67. Tell me about a performance problem.**
Recording cost most of the run: 45,000 events per second against several hundred thousand without. Profiling showed that each snapshot copied all programs. Programs never change in place, so snapshots now share them. One snapshot went from about 35 ms to under 0.4, and the recorded run to about 230,000 events per second.

**68. How did you verify the algorithms?**
Hand-solved cases, a second scheduler written as a tick loop that agrees on 300 random workloads for each of seven policies, properties such as "Optimal is never beaten", 17 invariants checked after every event in fuzz tests, and exhaustive search for the small concurrency programs.

**69. What are the main limitations?**
Known burst lengths, no page contents, one-level tables, one ready queue, atomic instructions with sequential consistency, detection only for mutexes. See [LIMITATIONS.md](LIMITATIONS.md).

**70. What would you do differently, or next?**
Pick something you actually tried. Good candidates: a heap for the ready queue with an explanation that does not need the full scan, per-CPU queues, or real-time scheduling. Say what it would cost.

---

## Practice routine

1. Pick five numbers at random. Answer aloud in under a minute each.
2. Show the matching demo without notes.
3. For every "why", find the line of code that proves it.
4. Ask yourself the follow-up: *what breaks if I remove this?* Then remove it and run the tests.
