# Thirty days with MOSAIC OS

One topic a day, about 60 to 90 minutes. You need basic C and Python; JavaScript and TypeScript come with practice.

**A good rhythm:** read the theory (10 minutes), answer the prediction *before* you run the experiment (5), run it (20), open the source files (15), do the exercise (30), then close everything and answer the self-assessment from memory (5).

The questions are original and written in the style of university and GATE papers. They are not official past questions. Exam Mode generates more of them, with solutions.

| Week | Days | Theme |
| --- | --- | --- |
| 1 | 1–5 | Processes and the kernel |
| 2 | 6–10 | CPU scheduling |
| 3 | 11–18 | Concurrency and deadlock |
| 4 | 19–24 | Memory |
| 5 | 25–30 | IPC, storage and your own work |

## Day 1: What is an operating system?

**Learning objectives**

- Name the two jobs of an OS: managing resources and providing abstractions
- Tell policy from mechanism
- Start MOSAIC and find its parts

**Intuitive theory.** Hardware offers one CPU, one stretch of memory and a slow disk. Programs want to believe that each has a CPU of its own, private memory and named files. The OS creates that belief and decides who gets the real thing at each moment. *Mechanism* is how something is done (switching the CPU); *policy* is what is decided (who is next). MOSAIC separates them in code: one `CpuManager`, ten policies.

**Real-life analogy.** A hotel. Guests see private rooms; the staff juggle one kitchen, one lift and a limited number of rooms.

**Relevant mathematics.** Sharing is accounting: over an interval of length T, busy + idle + switching time = T for each CPU.

**Important formulas**

- utilization = busy time / elapsed time
- throughput = finished processes / elapsed time

**Source files to inspect.** `src/desktop/registry.tsx`, `src/kernel/scheduling/Scheduler.ts`, `src/kernel/core/types.ts`

**Interactive experiment.** Boot the desktop, open three apps, open Task Manager. Then press Alt+X and find the CPU, the ready queue, the memory frames and the disk.

**Coding exercise.** In Python, model a counter with one clerk and customers (arrival, service time). Print when each finishes. You have just written FCFS.

**Expected observations.** Each window is a process with its own PID. Most of the time all of them wait for you, and the CPU is idle.

**Common mistakes**

- Thinking that the desktop *is* the OS. The kernel is what you see in X-Ray.
- Thinking that an open app uses the CPU all the time.

**Self-assessment**

1. Which two illusions does an OS create?
2. Is "shortest job first" a policy or a mechanism?
3. Why is the CPU mostly idle on your desktop?

**Relevant GATE topics.** Functions and types of operating systems; multiprogramming versus time sharing.

**University-style questions**

1. Explain multiprogramming, multitasking and multiprocessing with an example each. (6 marks)
2. "An operating system is a resource allocator and a control program." Discuss. (5 marks)

## Day 2: Kernel, user mode, system calls

**Learning objectives**

- Explain why two CPU modes exist
- Follow a system call from trap to return
- Tell system calls, exceptions and interrupts apart

**Intuitive theory.** If any program could write to the disk controller, one bug would destroy all files. So the CPU has a privileged mode. A program that needs something executes a trap; the CPU switches to kernel mode *and* jumps to an address the kernel chose. The program cannot choose where it lands, and that is the security. Three things enter the kernel: a system call (asked for), an exception (caused by the instruction) and an interrupt (caused by a device).

**Real-life analogy.** A bank counter. You never enter the vault; you hand in a form and the clerk checks it.

**Relevant mathematics.** If a call costs *c* and moves *n* bytes, the overhead per byte is c / n. That is why buffered I/O exists.

**Important formulas**

- mode switch ≠ context switch
- overhead per byte = c / n

**Source files to inspect.** `src/kernel/core/Interpreter.ts`, `docs/SYSTEM_CALLS.md`

**Interactive experiment.** In the terminal run `trace` with the PID of the Text Editor (find it with `ps`) before and after saving a file. In X-Ray, watch the CPU label change between user and kernel mode.

**Coding exercise.** In C, write a 1 MB file with `write` in chunks of 1 byte, 512 bytes and 64 KB and time it with `time`. Relate the result to c / n.

**Expected observations.** Saving a file causes open, write and close. Between write and close the process sleeps, because the disk is slow.

**Common mistakes**

- "Every system call causes a context switch."
- "printf is a system call." It is a library function that sometimes calls `write`.

**Self-assessment**

1. Who raises a page fault, and is it synchronous?
2. Why must the trap handler's address be set by the kernel?
3. Which instructions in MOSAIC are not system calls?

**Relevant GATE topics.** System calls, dual-mode operation, privileged instructions, interrupts versus traps.

**University-style questions**

1. Describe the steps of a system call with a neat diagram. (8 marks)
2. Which of these must be privileged: reading the clock, setting the timer, disabling interrupts, a trap? Justify. (4 marks)

## Day 3: Process creation and states

**Learning objectives**

- Draw the state diagram from memory
- Explain fork, exec, wait
- Say what a zombie and an orphan are

**Intuitive theory.** A process is a program in execution. It is READY when it could run, RUNNING when it does and WAITING when even a free CPU would not help it. This distinction is the heart of multiprogramming: a waiting process gives the CPU away. `fork` duplicates the caller, `exec` replaces its program, `wait` collects a child's result. A child that has exited but was not collected is a zombie.

**Real-life analogy.** A kitchen: orders not started (READY), on the stove (RUNNING), in the oven (WAITING; the cook does something else).

**Relevant mathematics.** fork doubles the number of processes that reach it, which gives a binary tree.

**Important formulas**

- n unconditional forks → 2ⁿ processes, 2ⁿ − 1 new

**Source files to inspect.** `src/kernel/process/ProcessManager.ts`, `src/features/scenarios/scenarios.ts`

**Interactive experiment.** IPC & Threads Lab → *Life of a process*: step event by event. Then *fork() three times*, and `fork 3` in the terminal with Task Manager in tree view.

**Coding exercise.** In C on Linux or WSL: print PID and parent PID after each of two `fork()` calls. Predict the number of lines first. Then call `sleep` before `wait` and find the zombie with `ps`.

**Expected observations.** A process that finishes I/O becomes READY even when the CPU is idle, and is dispatched by a separate event at the same instant.

**Common mistakes**

- Drawing an arrow from WAITING to RUNNING.
- Counting processes for `if (fork() == 0) fork();` as 4 instead of 3.

**Self-assessment**

1. Why does the kernel keep a zombie at all?
2. What happens to children when the parent dies?
3. How many processes do fork && fork, and fork || fork, create?

**Relevant GATE topics.** Counting processes and output lines after fork; state transitions.

**University-style questions**

1. Draw the seven-state model with suspended states and explain each transition. (8 marks)
2. How many times does `for (i = 0; i < 4; i++) fork(); printf("x");` print x? (3 marks)

## Day 4: PCB and context switching

**Learning objectives**

- List what a PCB contains and why
- Describe a context switch step by step
- Compute its overhead

**Intuitive theory.** To stop a process and continue it later as if nothing had happened, the kernel stores everything the CPU held: program counter, registers and memory map. That record, with accounting data, is the PCB. A context switch saves one and loads another. During it no user work is done. Afterwards the TLB and caches are cold, which often costs more than the switch.

**Real-life analogy.** Putting a jigsaw away in a labelled box to do your homework, and taking it out later.

**Relevant mathematics.** With quantum q and switch cost s, each cycle is q useful and s wasted.

**Important formulas**

- overhead = s / (q + s)
- CPU efficiency = q / (q + s)

**Source files to inspect.** `src/kernel/core/types.ts`, `src/kernel/scheduling/CpuManager.ts`

**Interactive experiment.** Scheduler Lab: Round Robin, quantum 4. Raise the switch cost from 0 to 4 and note utilization each time. In Task Manager look at the PCB of one process.

**Coding exercise.** In Python, plot q / (q + s) for s = 1 and q from 1 to 64.

**Expected observations.** With q = s the simulated CPU spends close to half its time on switching. In experiment A2 it is 48.9%.

**Common mistakes**

- Charging a switch when the same process continues.
- Forgetting that the TLB flush is part of the price.

**Self-assessment**

1. Which PCB fields would two threads share?
2. Why does MOSAIC charge nothing for the first dispatch?
3. What does an address-space identifier save?

**Relevant GATE topics.** Efficiency of Round Robin with switch overhead; contents of the PCB.

**University-style questions**

1. Explain the PCB with a diagram and its role in context switching. (7 marks)
2. A system has q = 10 ms and s = 1 ms. n CPU-bound processes run. What is the CPU efficiency? (3 marks)

## Day 5: Threads and concurrency

**Learning objectives**

- Say what threads share
- Tell concurrency from parallelism
- Decide between threads and processes

**Intuitive theory.** A thread is a flow of control inside a process. Threads share memory and files; each has its own program counter, registers and stack. They are cheap to create and to switch, and communicate by reading each other's variables, which is also the danger. *Concurrency* means overlapping in time, possible on one core. *Parallelism* means running at the same instant.

**Real-life analogy.** Two cooks in one kitchen share the fridge. Two restaurants do not.

**Relevant mathematics.** Amdahl: if a fraction p of the work can be parallel, n cores give at most 1 / ((1 − p) + p / n).

**Important formulas**

- speedup ≤ 1 / ((1 − p) + p / n)
- limit for n → ∞: 1 / (1 − p)

**Source files to inspect.** `src/kernel/core/types.ts`, `src/features/scenarios/scenarios.ts`

**Interactive experiment.** IPC & Threads Lab → *Threads versus processes*. Compare TLB flushes and page faults. In Scheduler Lab set two cores and compare the Gantt chart.

**Coding exercise.** In C with pthreads, or Python with `threading`, let two threads add to one counter 1,000,000 times. Run it five times.

**Expected observations.** The TLB survives a switch between threads of one process, and shared pages fault once.

**Common mistakes**

- "More threads always run faster."
- Confusing MOSAIC's simulated threads with the Web Worker that runs the simulator.

**Self-assessment**

1. What belongs to the thread and what to the process?
2. With p = 0.9, what is the best possible speedup?
3. What happens to the other threads when one crashes?

**Relevant GATE topics.** Threads versus processes, user-level versus kernel-level threads, what is shared.

**University-style questions**

1. Compare user-level and kernel-level threads. (6 marks)
2. 60% of a program is parallel. Find the speedup on 4 cores. (3 marks)

## Day 6: Scheduling fundamentals

**Learning objectives**

- Define turnaround, waiting and response time
- Read a Gantt chart
- Explain preemption

**Intuitive theory.** When several processes are READY, the short-term scheduler picks one. There is no best choice in general, because the goals conflict: high throughput, short waiting, quick response, fairness. Always ask which metric matters. A preemptive scheduler can take the CPU away, on a timer or when a better candidate arrives.

**Real-life analogy.** The triage nurse in an emergency room.

**Relevant mathematics.** All averages come from the completion time of each process.

**Important formulas**

- turnaround = completion − arrival
- waiting = turnaround − CPU time − I/O time
- response = first dispatch − arrival

**Source files to inspect.** `src/kernel/metrics/MetricsCollector.ts`, `src/kernel/scheduling/Scheduler.ts`, `src/kernel/scheduling/CpuLab.ts`

**Interactive experiment.** Scheduler Lab: enter P1 (0, 8), P2 (1, 4), P3 (2, 9), P4 (3, 5). Run FCFS and compute all three metrics by hand before you look.

**Coding exercise.** In Python: given a list of (name, start, end) segments and arrivals, compute the three metrics. Test it with the chart from the lab.

**Expected observations.** FCFS gives average waiting 8.75 and turnaround 15.25. Without preemption, waiting equals response when there is no I/O.

**Common mistakes**

- Counting I/O time as waiting.
- Using turnaround = completion when arrival is not 0.

**Self-assessment**

1. Which metric matters most for a text editor? For a payroll run?
2. Can waiting be smaller than response?
3. What are the long-, medium- and short-term schedulers?

**Relevant GATE topics.** Metrics from a Gantt chart; types of schedulers.

**University-style questions**

1. Define the scheduling criteria and state which should be maximised. (5 marks)
2. Explain preemptive and non-preemptive scheduling with an example. (5 marks)

## Day 7: FCFS and SJF

**Learning objectives**

- Solve both by hand
- Explain the convoy effect
- Prove that SJF is optimal for simultaneous arrivals

**Intuitive theory.** FCFS is a plain queue. One long job at the front delays everybody: the convoy effect. SJF picks the shortest next burst. Why it is optimal: take two neighbouring jobs, long before short, and swap them. The short one gains the length of the long one, and the long one loses only the length of the short one. The sum shrinks. Repeating this sorts by length.

**Real-life analogy.** A supermarket till: one full trolley before five people with a bottle of water.

**Relevant mathematics.** In order, job i waits for all before it, so the first burst counts n − 1 times. Put the smallest first.

**Important formulas**

- total waiting = Σ (n − i) · bᵢ for i = 1..n
- prediction: τₙ₊₁ = α tₙ + (1 − α) τₙ

**Source files to inspect.** `src/kernel/scheduling/FCFS.ts`, `src/kernel/scheduling/SJF.ts`

**Interactive experiment.** Scheduler Lab: bursts 5, 3, 8 all at time 0 under FCFS and SJF. Then Challenges → *Break the convoy*.

**Coding exercise.** In Python, try all 720 orders of six random bursts and confirm that sorting gives the smallest average waiting time.

**Expected observations.** FCFS waits average 13/3, SJF 5/3 in the project's golden case (5, 3, 1). For the four-job example FCFS gives 8.75 and SJF 7.75.

**Common mistakes**

- Looking at jobs that have not arrived yet.
- Calling SJF optimal when arrivals differ. Then SRTF is.

**Self-assessment**

1. Why is SJF hard to use in practice?
2. Who starves under SJF?
3. With α = 0.5, τ₀ = 10 and bursts 6, 4: what is τ₂?

**Relevant GATE topics.** Average waiting time for FCFS and SJF; exponential averaging.

**University-style questions**

1. Explain the convoy effect with an example. (4 marks)
2. For bursts 6, 8, 7, 3 at time 0, find the average waiting time under FCFS and SJF. (6 marks)

## Day 8: SRTF and Round Robin

**Learning objectives**

- Trace preemption at each arrival
- Trace the RR queue, including ties
- Choose a quantum with reasons

**Intuitive theory.** SRTF is SJF that reconsiders at every arrival: if the newcomer needs less than what the running process has *left*, it takes over. It minimises average waiting. Round Robin does not know bursts at all: everybody gets a slice, then goes to the back. It gives up waiting time to win response time.

**Real-life analogy.** SRTF: letting someone with one question go first, even in the middle of your conversation. RR: a talking stick.

**Relevant mathematics.** With n ready processes nobody waits longer than (n − 1)(q + s) for the next slice.

**Important formulas**

- response bound = (n − 1)(q + s)
- q ≥ longest burst ⇒ RR = FCFS

**Source files to inspect.** `src/kernel/scheduling/SRTF.ts`, `src/kernel/scheduling/RoundRobin.ts`, `src/kernel/scheduling/CpuManager.ts`

**Interactive experiment.** Run the four-job example under SRTF and RR with q = 1, 3 and 9. Then Challenges → *Find the best quantum*.

**Coding exercise.** Write RR in Python with a `deque`. Decide what happens when an arrival coincides with the end of a quantum, and compare with the lab.

**Expected observations.** SRTF averages 6.5. RR averages 13.5 with q = 3 and 12.5 with q = 1; with q ≥ 9 it equals FCFS at 8.75. A *smaller* quantum is not always worse for waiting.

**Common mistakes**

- Placing the preempted process before an arrival at the same instant. MOSAIC, like most textbooks, puts the arrival first.
- Comparing with the original burst in SRTF.

**Self-assessment**

1. Why does RR have a good response time and a bad turnaround?
2. Does a tie preempt in SRTF?
3. What limits q from below, and from above?

**Relevant GATE topics.** SRTF and RR charts, context-switch counts.

**University-style questions**

1. Solve P1(0,8), P2(1,4), P3(2,9), P4(3,5) with SRTF and RR (q = 3). (10 marks)
2. How does the quantum affect performance? (5 marks)

## Day 9: Priority scheduling and starvation

**Learning objectives**

- Apply both forms of priority scheduling
- Explain starvation and aging
- Explain priority inversion

**Intuitive theory.** The most important ready process runs. If important work keeps coming, the unimportant never runs: starvation. Aging fixes it by raising the priority with waiting time. A different trap is *priority inversion*: a low-priority process holds a lock that a high-priority one needs, and a medium one keeps the low one from running.

**Real-life analogy.** Boarding a plane by groups. Aging: after an hour at the gate, even group 9 gets on.

**Relevant mathematics.** With aging every I ms, a process of rank r reaches rank 0 after r · I ms at the latest.

**Important formulas**

- effective rank = rank − ⌊waited / I⌋

**Source files to inspect.** `src/kernel/scheduling/Priority.ts`, `src/kernel/scheduling/CpuManager.ts`

**Interactive experiment.** Challenges → *Rescue the report*. In the lab, compare *Priority (preemptive)* and *Priority with aging* on the same jobs, then change the aging interval.

**Coding exercise.** Extend your Python scheduler by priorities and aging. Plot the longest wait against the aging interval.

**Expected observations.** Aging costs extra preemptions and gives a bounded wait. For urgent processes it is worse than pure priority.

**Common mistakes**

- Not stating whether a small number means high priority.
- Thinking starvation and deadlock are the same.

**Self-assessment**

1. Is SJF a priority policy?
2. Why must an aged process keep its credit while it runs?
3. How does priority inheritance stop inversion?

**Relevant GATE topics.** Preemptive and non-preemptive priority; aging.

**University-style questions**

1. What is starvation? How does aging solve it? (5 marks)
2. Solve a five-process problem with bursts 10, 1, 2, 1, 5 and priorities 3, 1, 4, 5, 2. (6 marks; check: average waiting 8.2)

## Day 10: Multilevel scheduling

**Learning objectives**

- Tell MLQ and MLFQ apart
- Trace demotion and boost
- Explain how MLFQ finds interactive processes

**Intuitive theory.** One queue cannot suit both an editor and a compiler. A multilevel *queue* sorts processes into fixed classes. A multilevel *feedback* queue moves them: start at the top with a short slice; whoever uses it up drops to a longer, less urgent one. Processes that sleep often stay on top. The past predicts the future, and nobody has to declare anything. A periodic boost prevents starvation.

**Real-life analogy.** School: new pupils sit in front. Who talks too long moves back, and each term everyone starts in front again.

**Relevant mathematics.** With slices 4, 8, ∞ a job with burst b drops once if b > 4 and twice if b > 12.

**Important formulas**

- time at level k ≤ its quantum
- max. demotions = levels − 1

**Source files to inspect.** `src/kernel/scheduling/MLFQ.ts`, `src/kernel/scheduling/MultilevelQueue.ts`, `src/kernel/scheduling/CpuManager.ts`

**Interactive experiment.** Run the four-job example under MLFQ with 4, 8, FCFS and list the level changes. Then add a job with short bursts and I/O and see that it stays on top.

**Coding exercise.** Write a program description that cheats a naive MLFQ, which resets the slice after each block. Explain why it fails here.

**Expected observations.** Average response 4.5, much better than FCFS at 8.75, with waiting at 11.75.

**Common mistakes**

- Letting a level-1 process finish its slice when a level-0 process arrives.
- Resetting the allotment after I/O.

**Self-assessment**

1. What happens to long jobs without a boost?
2. Which parameters must be chosen for MLFQ?
3. When is HRRN a good alternative?

**Relevant GATE topics.** Multilevel feedback queue parameters and traces.

**University-style questions**

1. Explain multilevel feedback queue scheduling with a diagram. (8 marks)
2. Compare MLQ and MLFQ. (4 marks)

## Day 11: Race conditions and critical sections

**Learning objectives**

- Find a race in code
- Count interleavings
- State the three requirements

**Intuitive theory.** `x = x + 1` is a read, an addition and a write. If two threads interleave, one update can vanish. The result depends on timing, so testing rarely finds it. The code that touches shared data is the critical section. A correct protocol guarantees mutual exclusion, progress (a free section can be entered) and bounded waiting.

**Real-life analogy.** Two people edit the same document offline, and the last upload wins.

**Relevant mathematics.** Two threads with m and n atomic steps have C(m + n, m) interleavings.

**Important formulas**

- C(6, 3) = 20 for two increments
- only 2 of the 20 are correct

**Source files to inspect.** `src/kernel/synchronization/ConcurrencyVM.ts`, `src/kernel/synchronization/Problems.ts`

**Interactive experiment.** Sync Lab → *Race condition*: produce 1 instead of 2 by choosing the steps yourself. Then press *Explore all schedules*. Challenges → *Stop the race*.

**Coding exercise.** In Python, generate all interleavings of two three-step increments and count the results.

**Expected observations.** 18 of 20 schedules lose an update. The two sequential ones are the only correct ones.

**Common mistakes**

- "It printed the right result, so there is no race."
- Protecting the write but not the read.

**Self-assessment**

1. Can a race happen on one core?
2. What is wrong with testing a flag and then setting it?
3. Is reading shared data without writing a race?

**Relevant GATE topics.** Possible final values of shared variables; critical-section requirements.

**University-style questions**

1. What are the requirements for a solution to the critical-section problem? (6 marks)
2. x = 5; P1: x = x + 3; P2: x = x − 2. List all possible final values. (4 marks)

## Day 12: Peterson's algorithm

**Learning objectives**

- Write it from memory
- Argue for its three properties
- Explain why hardware needs more

**Intuitive theory.** Each process announces interest (`flag[i] = true`) and then offers the other to go first (`turn = j`). It waits only while the other is interested *and* it is the other's turn. `turn` can hold only one value, so not both can wait and not both can pass. The order of the first two lines is essential. On modern CPUs stores may be delayed, which breaks it without fences.

**Real-life analogy.** Two polite people at a door: "I would like to go in, but after you."

**Relevant mathematics.** Assume both are inside. Then both saw flag = true and must have seen turn in their own favour, but turn has one value: contradiction.

**Important formulas**

- wait while flag[j] ∧ turn = j

**Source files to inspect.** `src/kernel/synchronization/Problems.ts`, `tests/algorithms/concurrency.test.ts`

**Interactive experiment.** Sync Lab → *Peterson*. Explore the correct version, the swapped one and the one without `turn`. Replay the reported schedule step by step.

**Coding exercise.** Implement it in C with two pthreads, first with plain ints, then with `atomic_int`. Compare the results at `-O2`.

**Expected observations.** Correct: 278 states and no violation. Swapped: both inside after 10 steps. Without `turn`: both spin forever.

**Common mistakes**

- Swapping the two entry lines.
- Claiming it works for n processes as it is.

**Self-assessment**

1. Which property fails without `turn`?
2. Why is it called busy waiting?
3. What does test-and-set offer that plain reads and writes do not?

**Relevant GATE topics.** Checking proposed two-process solutions; test-and-set and compare-and-swap.

**University-style questions**

1. Prove that Peterson's solution satisfies all three requirements. (8 marks)
2. Give a mutual exclusion solution with TestAndSet. Is waiting bounded? (6 marks)

## Day 13: Mutexes and semaphores

**Learning objectives**

- Define both precisely
- Compute semaphore values
- Use a semaphore for ordering

**Intuitive theory.** Instead of spinning, a thread can sleep until it is woken. A *mutex* is a lock with an owner. A *semaphore* is a counter with a queue: `wait` takes a permit or sleeps, `signal` returns one or wakes a sleeper. Started at 1 it protects; started at n it counts resources; started at 0 it orders events: "B only after A".

**Real-life analogy.** Mutex: the key to the toilet. Semaphore: the board of free places in a car park.

**Relevant mathematics.** In the classical definition the value may be negative, and −k means k sleepers.

**Important formulas**

- value = initial − waits + signals
- number asleep = max(0, −value)

**Source files to inspect.** `src/kernel/synchronization/Mutex.ts`, `src/kernel/synchronization/Semaphore.ts`, `src/kernel/synchronization/SynchronizationManager.ts`

**Interactive experiment.** Guided Labs → *Semaphores*. In IPC & Threads Lab compare *Threads racing on a counter* with *Threads with a mutex*.

**Coding exercise.** Using only two semaphores, make three Python threads print A, B, C in order. Then make it repeat.

**Expected observations.** With the mutex the counter reaches 10; without, 5. The mutex version has more context switches.

**Common mistakes**

- Letting another thread unlock a mutex.
- Forgetting that MOSAIC shows 0 plus a queue where a book shows −2.

**Self-assessment**

1. A semaphore starts at 7; 20 waits and 15 signals follow. What is its value?
2. What is hand-off, and why does it bound waiting?
3. When is spinning better than sleeping?

**Relevant GATE topics.** Semaphore values and possible outputs with binary semaphores.

**University-style questions**

1. Differentiate between a mutex and a semaphore. (5 marks)
2. Give the implementation of wait and signal without busy waiting. (6 marks)

## Day 14: Producer–consumer and readers–writers

**Learning objectives**

- Write both solutions
- Explain why the order of waits matters
- Discuss who may starve

**Intuitive theory.** A bounded buffer needs three things: a mutex for the buffer, a count of empty slots and a count of full ones. Producers wait on `empty`, consumers on `full`. Take the counting semaphore *before* the mutex, or you sleep with the key in your pocket. In readers–writers, many may read at once. The simple solution lets readers in as long as one is inside, so writers can starve.

**Real-life analogy.** A conveyor belt between baker and packer. A museum that is repainted only when it is empty.

**Relevant mathematics.** empty + full = capacity whenever nobody is between the two operations.

**Important formulas**

- empty₀ = n, full₀ = 0, mutex₀ = 1

**Source files to inspect.** `src/kernel/synchronization/Problems.ts`, `src/apps/sync/SyncLab.tsx`

**Interactive experiment.** Sync Lab → *Producer–consumer*, variant with the mutex first, and explore. Then *Readers–writers* under all three policies.

**Coding exercise.** Write the bounded buffer in C with pthreads and `sem_t`. Break it by swapping the two waits, and find out how long it takes to hang.

**Expected observations.** The wrong order deadlocks after 4 steps in the explorer; in real C it may take a long time to happen. That contrast is the lesson.

**Common mistakes**

- Forgetting that the last reader must release the lock.
- Using `if` instead of `while` with condition variables.

**Self-assessment**

1. Can you swap the two *signals*?
2. Which policy would you choose for a news site?
3. What does a turnstile do?

**Relevant GATE topics.** Finding errors in semaphore solutions; initial values.

**University-style questions**

1. Solve the bounded-buffer problem with semaphores. (8 marks)
2. Give a solution to the first readers–writers problem. Why can writers starve? (8 marks)

## Day 15: Dining philosophers

**Learning objectives**

- Explain the deadlock
- Give three remedies and what each breaks
- Judge them by concurrency

**Intuitive theory.** Five philosophers, five forks, and everyone needs two. If each takes the left one first, all may hold one and wait forever. The problem models processes that need several locks. Remedies: a global order of forks (no cycle possible), a waiter (pick up both or none), or one seat fewer.

**Real-life analogy.** Two children, one pencil and one sharpener, and each has grabbed one.

**Relevant mathematics.** At most ⌊n / 2⌋ can eat at once.

**Important formulas**

- max. eating = ⌊n / 2⌋
- with n − 1 seats somebody always gets two forks (pigeonhole)

**Source files to inspect.** `src/kernel/synchronization/Problems.ts`, `src/apps/sync/visuals.tsx`

**Interactive experiment.** Sync Lab → *Dining philosophers*: run the naive version with round robin until it stops. Then explore the other strategies with four seats. Challenges → *Dinner without disaster*.

**Coding exercise.** Write it in Python with `threading.Lock`, using the ordered version. Count how many eat at the same time.

**Expected observations.** Naive with five: deadlock after 15 steps, among 12,375 states. The remedies: none in any schedule for four philosophers.

**Common mistakes**

- Believing that a pause before the second fork helps. It makes it rarer or more frequent, never impossible.
- Overlooking that no deadlock does not mean no starvation.

**Self-assessment**

1. Why is one left-handed philosopher enough?
2. Which condition does the waiter break?
3. Can a philosopher starve with ordered forks?

**Relevant GATE topics.** Minimum resources to avoid deadlock; semaphore solutions.

**University-style questions**

1. Explain the dining philosophers problem and give a deadlock-free solution. (8 marks)
2. For n philosophers, how many must be left-handed at least to avoid deadlock? (2 marks)

## Day 16: Deadlock conditions

**Learning objectives**

- State the four conditions
- Read a resource allocation graph
- Compute the minimum number of resources

**Intuitive theory.** Deadlock needs four things at once: resources that cannot be shared, holding one while waiting for another, no way to take one away, and a circle of waiting. Break any one and deadlock is impossible. In a resource allocation graph an arrow from process to resource means "wants", and from resource to process "is held by". With one instance per resource a cycle *is* a deadlock; with several it is only a warning.

**Real-life analogy.** Four cars at a crossroads without lights, each blocking the next.

**Relevant mathematics.** Worst case: each of n processes holds one less than its maximum mᵢ. One more unit then guarantees that somebody finishes.

**Important formulas**

- deadlock-free if resources ≥ Σ (mᵢ − 1) + 1

**Source files to inspect.** `src/kernel/deadlock/Detection.ts`, `src/kernel/deadlock/WaitForGraph.ts`, `src/apps/deadlock/GraphLab.tsx`

**Interactive experiment.** Deadlock Lab → *Resource graph*: load the examples with and without a second instance. Build a cycle that is not a deadlock.

**Coding exercise.** In Python, write a depth-first cycle search on a dict of lists. Return the cycle, not only True.

**Expected observations.** The lab lists which conditions hold. The two-instance example has a cycle and no deadlock.

**Common mistakes**

- "Cycle, therefore deadlock" without checking instances.
- Confusing the direction of arrows.

**Self-assessment**

1. Three processes need 2 units each. How many units prevent deadlock?
2. Which condition does spooling remove?
3. Can a single process deadlock?

**Relevant GATE topics.** Minimum number of resources; RAG interpretation.

**University-style questions**

1. Explain the necessary conditions for deadlock. (4 marks)
2. A system has 6 units and n processes that need 2 each. For which n is it deadlock-free? (3 marks)

## Day 17: Banker's algorithm

**Learning objectives**

- Compute Need and a safe sequence
- Decide a request in three steps
- Tell unsafe from deadlocked

**Intuitive theory.** Avoidance grants a request only if afterwards everyone could still finish, even if all asked for their maximum. The safety check simulates that: find a process whose remaining need fits into what is free, let it finish, collect everything it held, repeat. Picking any process that fits is always right, because finishing only increases the free amount.

**Real-life analogy.** A banker with a small safe and customers with credit limits.

**Relevant mathematics.** Need = Max − Allocation; the check is O(m · n²).

**Important formulas**

- Need = Max − Allocation
- Work ← Work + Allocation[i]
- safe ⇔ a safe sequence exists

**Source files to inspect.** `src/kernel/deadlock/BankersAlgorithm.ts`, `src/apps/deadlock/Banker.tsx`

**Interactive experiment.** Deadlock Lab → *Banker's algorithm*: solve the classic state by hand, then compare. Request (1, 0, 2) for P1. Challenges → *Safe passage* and *The banker says no*.

**Coding exercise.** Write `is_safe` in Python and compare it with trying all permutations for n = 5 on 100 random states.

**Expected observations.** The classic state has 16 safe sequences. Your order may differ from the book and still be right.

**Common mistakes**

- Adding Need to Work instead of Allocation.
- Rejecting a safe sequence because it is not the one printed in the solution.
- Calling a request beyond Max "wait". It is an error.

**Self-assessment**

1. Why can an unsafe state end well?
2. What must processes know in advance?
3. Which three checks does a request pass?

**Relevant GATE topics.** Safe state and request questions; maximum requests that keep a state safe.

**University-style questions**

1. For the given Allocation, Max and Available, find Need and test for safety. (10 marks)
2. Differentiate between deadlock prevention and avoidance. (5 marks)

## Day 18: Deadlock detection and recovery

**Learning objectives**

- Run the detection algorithm
- Compare it with Banker's
- Choose a victim with reasons

**Intuitive theory.** If deadlock is rare, let it happen, notice it and break it. Detection uses the same loop as Banker's, but with *current requests* instead of possible maxima. Recovery ends processes or takes resources away. Ending one at a time and checking again loses less work than ending all.

**Real-life analogy.** Smoke detectors instead of a ban on cooking.

**Relevant mathematics.** Checking every t seconds costs detection time / t; waiting longer means more processes get stuck.

**Important formulas**

- Request ≤ Work → finish and release

**Source files to inspect.** `src/kernel/deadlock/Detection.ts`, `src/kernel/synchronization/SynchronizationManager.ts`

**Interactive experiment.** Terminal: `deadlock create`, wait a moment, `deadlock`, then `deadlock recover`. Watch it in Deadlock Lab → *Live machine*. Challenges → *One must go*.

**Coding exercise.** Extend your cycle finder: choose the victim with the smallest cost, remove it and repeat.

**Expected observations.** Detection happens at the lock request that closes the circle, not on a timer. In experiment D2 ending 2.65 processes on average was enough, where 4.6 were deadlocked.

**Common mistakes**

- Using maximum needs in detection.
- Leaving out processes that hold nothing: they are never part of the deadlock.

**Self-assessment**

1. Why does the live search start at the thread that just blocked?
2. Why might the same victim be chosen again and again?
3. What does a database do instead of killing?

**Relevant GATE topics.** Detection with several instances; differences to avoidance.

**University-style questions**

1. Explain deadlock detection for multiple instances with an example. (8 marks)
2. What factors influence victim selection? (4 marks)

## Day 19: Contiguous memory allocation

**Learning objectives**

- Place blocks with four strategies
- Tell internal from external fragmentation
- Explain compaction and its cost

**Intuitive theory.** Each process gets one piece of memory. When processes come and go, holes remain. First Fit takes the first that fits, Best Fit the tightest, Worst Fit the largest, Next Fit continues where it stopped. After a while enough memory is free, but in pieces that are too small: external fragmentation. Compaction pushes everything together, at the price of copying it.

**Real-life analogy.** Parking along a street without marked spaces.

**Relevant mathematics.** The fifty-percent rule: with First Fit, N allocated blocks leave about N / 2 holes.

**Important formulas**

- external fragmentation index here = 1 − largest hole / total free
- internal = block size − requested size

**Source files to inspect.** `src/kernel/memory/ContiguousAllocation.ts`, `src/kernel/memory/BuddyAllocator.ts`

**Interactive experiment.** Memory Lab → *Contiguous allocation*, and the *Buddy system* tab. Algorithm Battle → *Contiguous allocation*. Challenges → *Everything must fit* and *Make room*.

**Coding exercise.** Write the four strategies in C over an array of holes. Test with holes 100, 500, 200, 300, 600 and requests 212, 417, 112, 426.

**Expected observations.** Only Best Fit places all four there. Over random sequences the strategies differ by a few percent.

**Common mistakes**

- Not merging neighbouring holes on release.
- Believing Best Fit always wins; it leaves tiny slivers.

**Self-assessment**

1. Why does the buddy system find a buddy with XOR?
2. When is compaction impossible?
3. What does Worst Fit hope for?

**Relevant GATE topics.** Placement problems with fixed and variable partitions; buddy system.

**University-style questions**

1. Holes of 100, 500, 200, 300 and 600 KB: place 212, 417, 112 and 426 KB with each strategy. (8 marks)
2. Compare internal and external fragmentation. (4 marks)

## Day 20: Paging

**Learning objectives**

- Split an address into page and offset
- Compute page table sizes
- Explain what paging gains and loses

**Intuitive theory.** Cut virtual memory into pages and physical memory into frames of the same size, and keep a table. Now any page fits anywhere, and external fragmentation is gone. The price is a table per process, one more lookup, and half a page wasted on average at the end of each process.

**Real-life analogy.** A book whose pages are stored in random drawers, with an index telling which drawer.

**Relevant mathematics.** If the page size is 2ᵏ, the offset is the lowest k bits and the page number is the rest.

**Important formulas**

- page = ⌊a / size⌋, offset = a mod size
- entries = 2^(address bits) / page size
- table size = entries × entry size

**Source files to inspect.** `src/kernel/memory/AddressTranslation.ts`, `src/kernel/memory/MemoryManager.ts`, `src/kernel/memory/Segmentation.ts`

**Interactive experiment.** Memory Lab → *Translation and TLB*: translate 2500 with 1 KB pages. Terminal: `pages` with a PID. Compare with the *Segmentation* tab.

**Coding exercise.** In C, extract page number and offset with shifts and masks. Check them against division and remainder.

**Expected observations.** 2500 → page 2, offset 452 → frame 5 → 5572. The offset never changes.

**Common mistakes**

- Mixing up bits and bytes.
- Using the frame size as something different from the page size.

**Self-assessment**

1. Why are page sizes powers of two?
2. How large is a one-level table for 32 bits, 4 KB pages, 4-byte entries?
3. What do protection bits add?

**Relevant GATE topics.** Address splitting, table size, multilevel tables, inverted tables.

**University-style questions**

1. Explain paging hardware with a diagram. (8 marks)
2. For 32-bit addresses, 4 KB pages and 4-byte entries, find the table size and the number of levels needed so that each table fits in a page. (5 marks)

## Day 21: Address translation and the TLB

**Learning objectives**

- Compute effective access time
- Explain TLB flush and address-space IDs
- Tell a TLB miss from a page fault

**Intuitive theory.** With the table in memory, each access would cost two. The TLB remembers recent translations. Because programs stay in the same few pages for a while, small TLBs reach high hit ratios. After a switch to another process the entries are wrong: flush them, or label them with an address-space ID.

**Real-life analogy.** The sticky note with the three phone numbers you always call.

**Relevant mathematics.** Weighted average of the hit path and the miss path.

**Important formulas**

- EAT = h (t + m) + (1 − h)(t + 2m)
- k levels: a miss costs t + (k + 1) m

**Source files to inspect.** `src/kernel/memory/AddressTranslation.ts`, `src/kernel/memory/MemoryManager.ts`

**Interactive experiment.** Translation and TLB tab: replay a reference string with 2, 4 and 8 entries. On the live machine compare TLB hits with quantum 1 and quantum 20 in System Monitor.

**Coding exercise.** In Python, simulate an LRU TLB with `OrderedDict`. Feed it sequential, looping and random page strings.

**Expected observations.** t = 10, m = 100, h = 0.8 gives 130 ns. A loop one page larger than the TLB never hits under LRU.

**Common mistakes**

- Forgetting the final memory access on a miss.
- Counting a TLB miss as a page fault.

**Self-assessment**

1. What hit ratio gives EAT ≤ 115 ns with t = 10 and m = 100?
2. Why do threads of one process not need a flush?
3. What is TLB reach?

**Relevant GATE topics.** Effective access time with TLB and multilevel paging.

**University-style questions**

1. TLB 20 ns, memory 100 ns, hit ratio 90%: find the EAT for one and for two levels. (5 marks)
2. Explain the role of the TLB with a diagram. (6 marks)

## Day 22: Virtual memory and demand paging

**Learning objectives**

- Trace a page fault
- Compute access time with faults
- Explain the dirty bit

**Intuitive theory.** Load a page only when it is touched. If it is absent, the hardware raises a page fault. The kernel finds a frame, perhaps evicting a page, reads the page from disk and *repeats the instruction*. The program never notices, except by the time. Since a disk is about 100,000 times slower than memory, even rare faults dominate.

**Real-life analogy.** Keeping only today's books on the desk. Fetching another means a walk to the library.

**Relevant mathematics.** With m = 100 ns and 8 ms per fault, p = 0.001 gives about 8,100 ns: 81 times slower.

**Important formulas**

- EAT = (1 − p) · m + p · fault time
- with dirty pages: fault time + d · write-back time

**Source files to inspect.** `src/kernel/memory/MemoryManager.ts`, `src/kernel/io/IOManager.ts`

**Interactive experiment.** IPC & Threads Lab → *Demand paging under pressure*, stepwise. On the desktop type `frames 10`, switch between windows with X-Ray open, and see the faults.

**Coding exercise.** In Python, plot EAT against p from 10⁻⁷ to 10⁻² with logarithmic axes. Mark where the slowdown is 10%.

**Expected observations.** The scenario shows 8 faults in 18 references and 2 evictions. While one process waits for the disk, the other one runs.

**Common mistakes**

- Continuing with the *next* instruction after a fault.
- Forgetting the write-back of a dirty victim.

**Self-assessment**

1. Why must the instruction be restartable?
2. What does the valid bit mean here?
3. Why does MOSAIC pin a page until the retry?

**Relevant GATE topics.** EAT with page fault rate; steps of fault handling.

**University-style questions**

1. Describe the steps in handling a page fault with a diagram. (8 marks)
2. Memory 200 ns, fault 8 ms. Which fault rate keeps the slowdown under 10%? (4 marks)

## Day 23: Page replacement

**Learning objectives**

- Trace FIFO, LRU, Optimal and Clock
- Explain Belady's anomaly
- Say why LRU is approximated

**Intuitive theory.** When memory is full, somebody must go. FIFO evicts the oldest, LRU the one unused for longest, Optimal the one needed furthest in the future. Optimal cannot be built, but it shows how good one could be. Exact LRU would need work on every access, so kernels use one reference bit and a clock hand.

**Real-life analogy.** Which jacket leaves the full wardrobe? The oldest, the one not worn for longest, or, if you knew the future, the one you will need last.

**Relevant mathematics.** Stack property: pages(n frames) ⊆ pages(n + 1 frames). LRU and Optimal have it, FIFO does not.

**Important formulas**

- fault rate = faults / references
- compulsory faults = distinct pages

**Source files to inspect.** `src/kernel/memory/ReplacementPolicy.ts`, `src/kernel/memory/PageReplacement.ts`

**Interactive experiment.** Memory Lab → *Page replacement* with 7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1 and 3 frames. Then Belady's string with 3 and 4 frames. Challenges → *Page fault budget*, *Summon Belady*.

**Coding exercise.** Write FIFO, LRU and Optimal in Python. Search random strings for Belady's anomaly and count how often it appears.

**Expected observations.** 15, 12 and 9 faults. FIFO goes from 9 to 10 with one more frame. In 10,000 random strings the anomaly appears in 0.14%.

**Common mistakes**

- Reordering on a hit in FIFO.
- Not reordering on a hit in LRU.

**Self-assessment**

1. For which pattern is LRU the worst choice?
2. Why is Optimal useful although it is impossible?
3. What does Clock do when all bits are set?

**Relevant GATE topics.** Counting faults; Belady's anomaly; stack algorithms.

**University-style questions**

1. For the given string and 3 frames, find the faults for FIFO, LRU and Optimal. (9 marks)
2. What is Belady's anomaly? Give an example. (4 marks)

## Day 24: Thrashing and working sets

**Learning objectives**

- Explain the curve of CPU use versus processes
- Compute a working set
- Name the cures

**Intuitive theory.** Each process needs a minimum of pages to make progress, its working set. When the sum exceeds memory, every process keeps stealing pages that another one needs next. All of them wait for the disk and the CPU idles. An OS that then admits more processes makes it worse.

**Real-life analogy.** Ten people cooking on one small table, each moving the others' things away.

**Relevant mathematics.** D = Σ |Wᵢ|. If D > number of frames, thrashing follows.

**Important formulas**

- W(t, Δ) = pages used in the last Δ references
- D = Σ |Wᵢ| ≤ frames

**Source files to inspect.** `src/kernel/memory/PageReplacement.ts`, `src/kernel/core/Workloads.ts`, `src/features/experiments/experiments.ts`

**Interactive experiment.** IPC & Threads Lab → *Thrashing*. Read experiment F4 in `docs/EXPERIMENT_RESULTS.md`. In the page replacement lab, look at the working-set curve.

**Coding exercise.** In Python, compute the working-set size over time for a string with two phases. What does the change of phase look like?

**Expected observations.** CPU use rises from 41.9% (1 process) to 71.8% (4) and falls to 55.7% (12). The scenario reaches 48 faults in 50 references.

**Common mistakes**

- Curing low CPU use by starting more programs.
- Choosing Δ too small, so the set misses pages, or too large, so it spans phases.

**Self-assessment**

1. What is locality, and which two kinds are there?
2. Why does global replacement spread thrashing?
3. What does page-fault-frequency control do?

**Relevant GATE topics.** Working-set size; causes and prevention of thrashing.

**University-style questions**

1. What is thrashing? Explain the working-set model. (8 marks)
2. For the string 1 2 1 3 2 4 1 and Δ = 4, find the working set after the last reference. (3 marks)

## Day 25: Inter-process communication

**Learning objectives**

- Compare shared memory and message passing
- Explain blocking, non-blocking and rendezvous
- Pick a mechanism for a task

**Intuitive theory.** Isolation protects processes from each other, so communication needs help. With *message passing* the kernel copies data and synchronises. With *shared memory* the kernel only sets things up; afterwards accesses are fast, and synchronising is your job. A bounded channel makes a fast sender wait: back-pressure.

**Real-life analogy.** Letters through a post office versus a shared whiteboard.

**Relevant mathematics.** Messages: 2 calls each. Shared memory with two semaphores: 4 calls per item, but no copying.

**Important formulas**

- cost(messages) = n (2c + 2 · size · copy)
- cost(shared) = setup + n · 4c

**Source files to inspect.** `src/kernel/ipc/IpcManager.ts`, `src/features/scenarios/scenarios.ts`

**Interactive experiment.** IPC & Threads Lab: *Message passing*, *Shared memory with a semaphore pair*, *Non-blocking send*. Compare the counters.

**Coding exercise.** In C on Linux or WSL: connect a parent and child with `pipe()`. Then send 1 GB in blocks of different sizes and measure.

**Expected observations.** 8 system calls against 16 for four small values. The non-blocking sender loses messages.

**Common mistakes**

- "Shared memory is always faster."
- Ignoring the return value of a non-blocking send.

**Self-assessment**

1. What does capacity 0 mean?
2. At which message size does shared memory win in the formula above?
3. Why must a pipe's unused end be closed?

**Relevant GATE topics.** IPC mechanisms; pipes; synchronisation needed with shared memory.

**University-style questions**

1. Compare the two models of IPC with diagrams. (7 marks)
2. Explain ordinary and named pipes. (5 marks)

## Day 26: File systems

**Learning objectives**

- Follow a path to its blocks
- Separate directory, inode and data
- Explain descriptors

**Intuitive theory.** A file system turns numbered blocks into named files. A directory maps names to inode numbers. The inode holds size, times, permissions and block locations. A bitmap records free blocks. Opening a file creates an entry in the process's table, and the small number returned is the descriptor.

**Real-life analogy.** A library: catalogue (directory), index card (inode), shelves (blocks).

**Relevant mathematics.** A file of s bytes needs ⌈s / B⌉ blocks and wastes B − (s mod B) bytes in the last one, unless it fits exactly.

**Important formulas**

- blocks = ⌈size / B⌉
- bitmap size = number of blocks / 8 bytes

**Source files to inspect.** `src/kernel/filesystem/VirtualFileSystem.ts`, `src/kernel/filesystem/FileManager.ts`

**Interactive experiment.** In the terminal: `mkdir`, `write`, `ls -l`, `cat`, `mv`, `rm`. Then save a file in the Text Editor and follow open, write, disk and close in X-Ray.

**Coding exercise.** In Python, build a tiny file system on a `bytearray`: bitmap, inodes and one directory.

**Expected observations.** Renaming moves no blocks. A one-byte file occupies a whole block.

**Common mistakes**

- Looking for the name inside the inode.
- Thinking that deleting erases the data. It frees the blocks.

**Self-assessment**

1. What makes hard links possible?
2. Why check the space before overwriting a file?
3. What would a journal add?

**Relevant GATE topics.** Directory structures, inodes, bitmap size, open-file tables.

**University-style questions**

1. Explain directory structures with diagrams. (8 marks)
2. A 1 TB disk with 4 KB blocks: how large is the bitmap? (3 marks)

## Day 27: File allocation

**Learning objectives**

- Compare the three methods
- Count disk accesses
- Compute the largest file with an inode

**Intuitive theory.** *Contiguous*: fast, but fragments and cannot grow. *Linked*: every block points to the next; no fragmentation, but reaching block i means walking there. *Indexed*: a block of pointers, so two reads to anywhere. UNIX inodes combine direct pointers for small files with single, double and triple indirect ones for large files.

**Real-life analogy.** A film on one reel; a treasure hunt; a table of contents.

**Relevant mathematics.** With p = B / P pointers per block: (d + p + p² + p³) · B.

**Important formulas**

- reads for block i: 1, i + 1, 2
- p = block size / pointer size

**Source files to inspect.** `src/kernel/filesystem/BlockAllocator.ts`, `src/kernel/filesystem/AllocationLab.ts`, `src/apps/disk/DiskApp.tsx`

**Interactive experiment.** Disk Lab → *File allocation*: create and delete until contiguous fails with free blocks left. Compare the head travel.

**Coding exercise.** In C: given a logical block number and an inode with 12 direct pointers and p = 1024, print which level of indirection is used.

**Expected observations.** Contiguous fails first, although blocks are free. Indexed uses one more block per file.

**Common mistakes**

- Forgetting the index block when counting.
- Assuming that the inode must be read from disk each time.

**Self-assessment**

1. Which method suits a video file? A log file?
2. How does FAT speed up linked allocation?
3. What is lost if one block of a linked file is damaged?

**Relevant GATE topics.** Maximum file size, number of accesses for each method.

**University-style questions**

1. Explain the file allocation methods with diagrams. (10 marks)
2. 12 direct, 1 single and 1 double indirect pointer, 4 KB blocks, 4-byte pointers: find the maximum file size. (4 marks)

## Day 28: Disk scheduling

**Learning objectives**

- Trace six algorithms
- State your conventions
- Compare average and worst case

**Intuitive theory.** On a magnetic disk moving the head dominates. FCFS zigzags. SSTF takes the nearest and can starve distant requests. SCAN sweeps like a lift to the end and back; LOOK turns at the last request. The circular versions sweep one way only, which makes waiting more even.

**Real-life analogy.** A lift that serves floors on the way up, then on the way down.

**Relevant mathematics.** A sweep costs whole distances: LOOK upwards from h costs (max − h) + (max − min).

**Important formulas**

- movement = Σ |next − current|
- access time = seek + rotation / 2 + transfer

**Source files to inspect.** `src/kernel/io/DiskScheduler.ts`, `src/kernel/io/IOManager.ts`, `src/kernel/io/PollingModel.ts`

**Interactive experiment.** Disk Lab: 98 183 37 122 14 124 65 67 with head 53. Predict all six totals first. Algorithm Battle → *Disk scheduling*. Challenges → *Calm the disk head*.

**Coding exercise.** Write all six in Python and test them with the numbers from the lab.

**Expected observations.** 640, 236, 331, 382, 299 and 322 cylinders. In experiment E1 SSTF moves least, but its longest wait is above LOOK's.

**Common mistakes**

- Turning at the last request in SCAN.
- Leaving out the return sweep in C-SCAN, or not saying that you did.

**Self-assessment**

1. Why does the starting direction matter?
2. Why is SSTF not optimal?
3. What matters for an SSD instead?

**Relevant GATE topics.** Total head movement; average rotational latency; access time.

**University-style questions**

1. Head at 53; 98, 183, 37, 122, 14, 124, 65, 67. Find the movement for FCFS, SSTF, SCAN and LOOK. (10 marks)
2. A disk turns at 7200 rpm. What is the average rotational latency? (2 marks)

## Day 29: Integrated simulation

**Learning objectives**

- Explain one user action through all subsystems
- Predict the effect of a parameter and test it
- Use replay to investigate

**Intuitive theory.** The subsystems interact. A small quantum flushes the TLB more often. Few frames cause faults, faults fill the disk queue, and a full disk queue makes file saves slow. A good engineer forms a hypothesis, changes *one* thing and measures. Because MOSAIC is deterministic, any difference is caused by your change.

**Real-life analogy.** An orchestra: you can listen to one instrument, but the music is in how they play together.

**Relevant mathematics.** Report a mean with its spread over several seeds, never a single run.

**Important formulas**

- x̄ = Σ xᵢ / n
- s = √(Σ (xᵢ − x̄)² / (n − 1))

**Source files to inspect.** `src/kernel/debugging/Session.ts`, `src/kernel/core/Kernel.ts`, `src/features/experiments/experiments.ts`, `scripts/run-experiments.ts`

**Interactive experiment.** Kernel Inspector → *Time travel*: go back 200 events, branch, change the scheduler and compare. Run `npm run experiments:smoke` and read the generated tables.

**Coding exercise.** Write your own experiment in `experiments.ts`: does a larger TLB help more with a small quantum? State your hypothesis before you run it.

**Expected observations.** Going from 8 to 48 frames shortens the run in F1 from 1583 to 940 ms. In F5 the best scheduler for turnaround is not the one that finishes the batch first.

**Common mistakes**

- Changing two parameters at once.
- Drawing a conclusion from one seed.

**Self-assessment**

1. Which subsystem limits your desktop when you set 8 frames?
2. Why does replay need the journal *and* the seed?
3. What would make this simulator non-deterministic?

**Relevant GATE topics.** Mixed problems: scheduling with I/O and faults; CPU use with multiprogramming.

**University-style questions**

1. Describe what happens in the OS from a double-click on an icon until the window appears. (10 marks)
2. Processes spend 80% of their time on I/O. Estimate CPU use for 4 processes in memory with 1 − pⁿ. (3 marks)

## Day 30: Implement an independent OS feature

**Learning objectives**

- Plan, build, test and defend a change
- Write a short design document
- Present it in five minutes

**Intuitive theory.** You have understood a system when you can change it without breaking it. Choose one exercise from [CHALLENGES.md](CHALLENGES.md). Decide what must always be true (the invariant), write the test, build the smallest version, measure, and note what you rejected and why.

**Real-life analogy.** Reading recipes for a month, and now cooking for guests.

**Relevant mathematics.** Estimate the complexity of your change before measuring it, and compare.

**Important formulas**

- time, space and *what changes for n = 10 × larger*

**Source files to inspect.** `docs/CHALLENGES.md`, `docs/CODEBASE_TOUR.md`, `src/kernel/debugging/Invariants.ts`, `tests/unit/regressions.test.ts`

**Interactive experiment.** Add your feature as an option, so that the old and the new behaviour can be compared side by side in Algorithm Battle or an experiment.

**Coding exercise.** The feature itself, on your own branch, in at least three commits: test, implementation, documentation.

**Expected observations.** Something will break that you did not expect. Find out *why* before you fix it; that story is the best part of your interview.

**Common mistakes**

- Starting with the user interface.
- Choosing the largest exercise first.

**Self-assessment**

1. Which invariant does your feature add or change?
2. What would you do differently with one more week?
3. Which alternative did you reject, and for what reason?

**Relevant GATE topics.** None directly. It connects everything above.

**University-style questions**

1. Mini project: propose an extension to an OS simulator, with design, algorithm, test plan and results. (20 marks)

---

## After day 30

- Work through [INTERVIEW_PREP.md](INTERVIEW_PREP.md) aloud.
- Take five questions per day in Exam Mode until your average in every topic is above 80%.
- Build a second feature. The first shows that you can follow, the second that you can lead.
