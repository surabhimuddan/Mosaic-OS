import { explore } from '../../kernel/synchronization/ConcurrencyVM';
import {
  criticalSectionProblem,
  raceProblem,
} from '../../kernel/synchronization/Problems';
import { finalView } from './facts';
import type { Lab } from './types';

export const PART1: Lab[] = [
  {
    no: '01',
    title: 'Process creation and states',
    aim: 'Follow processes through new, ready, running, waiting and terminated, and name the event behind every transition.',
    prerequisites: [
      'What a program is',
      'The idea that one CPU core runs one instruction stream at a time',
    ],
    theory: [
      'A process is a program in execution. The kernel describes it in a process control block (PCB): identity, state, program counter, registers, open files, memory and accounting.',
      'A process is ready when it could run but has no CPU, and waiting when it could not run even with a free CPU, because it needs an event such as the end of an I/O operation.',
      'Only the scheduler moves a process to running. When I/O completes, an interrupt makes the process ready, never running.',
    ],
    algorithm: [
      'Create a PCB in state NEW and admit the process: READY.',
      'The scheduler dispatches it: RUNNING.',
      'On an I/O request it blocks: WAITING. The CPU goes to somebody else.',
      'The device interrupt makes it READY again.',
      'After its last instruction it is TERMINATED and its resources are returned.',
    ],
    pseudocode: `create(p):    p.state = NEW; admit(p)
admit(p):     p.state = READY; readyQueue.add(p)
dispatch():   p = policy.select(readyQueue); p.state = RUNNING
io(p):        p.state = WAITING; device.start(p); dispatch()
interrupt(p): p.state = READY; readyQueue.add(p)
exit(p):      p.state = TERMINATED; release(p); dispatch()`,
    tools: [{ type: 'scenario', id: 'states' }],
    setup:
      'Three processes under FCFS with a context switch of 1 ms. editor does I/O after 3 ms, player arrives at 1 ms, backup at 2 ms.',
    steps: [
      'Press Next and read each state change.',
      'Stop when editor requests I/O. Who gets the CPU, and why?',
      'Find the event at which editor becomes ready again. Is it running immediately?',
      'Select any bar to see the reason for that decision.',
    ],
    output: [
      {
        text: 'All three processes finish. The last one ends at 22 ms.',
        holds: () => finalView('states').now === 22,
      },
      {
        text: 'editor spends 6 ms waiting for I/O and 7 ms ready but not running. These are different columns.',
        holds: () =>
          finalView('states').processes.some(
            (p) => p.name === 'editor' && p.blocked === 6 && p.waiting === 7,
          ),
      },
      { text: 'After its I/O, editor passes through READY before it runs.' },
    ],
    explanation:
      'While editor waits for the device, the CPU does useful work for others. That is the whole point of multiprogramming: overlap the I/O of one process with the computation of another.',
    mistakes: [
      'Drawing an arrow from waiting to running. There is none.',
      'Counting I/O time as waiting time. Waiting time counts only time in the ready queue.',
      'Calling a program on disk a process.',
    ],
    viva: [
      [
        'What is the difference between a program and a process?',
        'A program is a passive file with instructions. A process is an execution of it, with a program counter, registers, memory and open resources. One program can have many processes.',
      ],
      [
        'Which transitions can the running process itself cause?',
        'Running to waiting, by a blocking request, and running to terminated, by exiting. It can also yield to ready.',
      ],
      [
        'Why does a completed I/O operation not resume the process directly?',
        'Another process holds the CPU. The interrupt makes the process eligible; the scheduler decides when it runs.',
      ],
      [
        'What is saved during a context switch?',
        'Program counter, registers, stack pointer and memory-management state go into the old PCB; the same fields are loaded from the new one.',
      ],
      [
        'What would the state diagram lack without preemption?',
        'The arrow from running to ready. A process would leave the CPU only by blocking or finishing.',
      ],
    ],
    exercise:
      'Set the scheduler to Round Robin with a quantum of 2 ms and predict the first 10 ms of the Gantt chart before you step through it.',
    code: {
      lang: 'c',
      text: `#include <stdio.h>

enum state { NEW, READY, RUNNING, WAITING, TERMINATED };

struct pcb {
    int pid;
    enum state state;
    int remaining_ms;
};

/* Legal moves, one row per current state. */
static const int allowed[5][5] = {
    [NEW]     = { [READY] = 1 },
    [READY]   = { [RUNNING] = 1 },
    [RUNNING] = { [READY] = 1, [WAITING] = 1, [TERMINATED] = 1 },
    [WAITING] = { [READY] = 1 },
};

int move(struct pcb *p, enum state next) {
    if (!allowed[p->state][next]) return -1;
    p->state = next;
    return 0;
}

int main(void) {
    struct pcb p = { 1, NEW, 5 };
    printf("new to ready: %d\\n", move(&p, READY));
    printf("ready to running: %d\\n", move(&p, RUNNING));
    struct pcb q = { 2, WAITING, 5 };
    printf("waiting to running: %d\\n", move(&q, RUNNING)); /* -1 */
    return 0;
}`,
    },
  },
  {
    no: '02',
    title: 'Parent and child processes',
    aim: 'Understand fork(), the process tree, wait(), zombies and orphans.',
    prerequisites: ['Lab 01', 'Return values of functions'],
    theory: [
      'fork() duplicates the calling process. Both copies continue after the call. The parent receives the PID of the child, the child receives 0.',
      'After fork() the two have separate memory: a variable changed in one is unchanged in the other. Real kernels copy pages only when one side writes to them (copy-on-write).',
      'A terminated child keeps its table entry, with its exit code, until the parent calls wait(). Until then it is a zombie. A child whose parent ends first is an orphan and is adopted by the init process.',
    ],
    algorithm: [
      'Allocate a PID and a PCB for the child.',
      'Copy the registers and the address space (or share it copy-on-write).',
      'Return the child’s PID to the parent and 0 to the child.',
      'On exit keep the PCB, record the exit code and wake a waiting parent.',
      'wait() collects the exit code and frees the entry.',
    ],
    pseudocode: `pid = fork()
if pid == 0:
    childWork(); exit(0)
else:
    parentWork()
    status = wait()        # reaps one child`,
    tools: [
      { type: 'scenario', id: 'fork-tree' },
      { type: 'scenario', id: 'parent-child' },
    ],
    setup:
      'The first simulation calls fork() three times in a row. The second starts two children and collects them with wait().',
    steps: [
      'Count the processes after each fork in the first simulation.',
      'Look at the parent column and draw the tree.',
      'In the second simulation, stop when quick has terminated. Which state is shown until the parent calls wait()?',
      'Find the wait() that blocks and the one that returns −1.',
    ],
    output: [
      {
        text: 'Three consecutive forks give 8 processes, from 7 successful fork() calls.',
        holds: () => {
          const v = finalView('fork-tree');
          return v.processes.length === 8 && v.counters.syscalls === 7;
        },
      },
      {
        text: 'quick ends at 5 ms but is reaped at 14 ms: it is a zombie for 9 ms.',
        holds: () => {
          const v = finalView('parent-child');
          return (
            v.processes.some((p) => p.name === 'quick' && p.completion === 5) &&
            v.log.some((e) => e.time === 14 && e.message.includes('wait() = 2'))
          );
        },
      },
      {
        text: 'The third wait() returns −1 because no child is left.',
        holds: () =>
          finalView('parent-child').log.some((e) =>
            e.message.includes('wait() = -1'),
          ),
      },
    ],
    explanation:
      'Every fork doubles the number of processes that reach the next line, hence 2ⁿ. A zombie uses no CPU or memory, only a table entry, but a server that never calls wait() eventually runs out of entries.',
    mistakes: [
      'Saying that the child starts at main(). It continues after fork().',
      'Assuming that the parent runs first. The order depends on the scheduler.',
      'Mixing up zombies (dead, not reaped) and orphans (alive, parent dead).',
    ],
    viva: [
      [
        'How many processes exist after fork(); fork(); fork();?',
        'Eight, including the original one. Each call is executed by every process that exists at that moment.',
      ],
      [
        'What does fork() return on failure?',
        '−1 in the caller. No child is created.',
      ],
      [
        'Why is a zombie kept at all?',
        'So that the parent can still read the exit status. Removing the entry at once would lose it.',
      ],
      [
        'What does exec() do to the PID?',
        'Nothing. It replaces the program inside the same process, so PID and parent stay the same.',
      ],
      [
        'How does copy-on-write make fork() cheap?',
        'Only page tables are copied. Pages are marked read-only and duplicated at the first write, so a fork followed by exec copies almost nothing.',
      ],
    ],
    exercise:
      'How many processes does fork() && fork(); create? Decide on paper first, then check with the Process creation topic in Exam Mode.',
    code: {
      lang: 'c',
      text: `#include <stdio.h>
#include <sys/wait.h>
#include <unistd.h>

int main(void) {
    int x = 10;
    pid_t pid = fork();
    if (pid < 0) { perror("fork"); return 1; }
    if (pid == 0) {
        x += 5;                       /* changes only the child's copy */
        printf("child  x=%d\\n", x);
        fflush(stdout);               /* _exit does not flush stdio buffers */
        _exit(3);
    }
    int status;
    waitpid(pid, &status, 0);         /* reap: no zombie remains */
    printf("parent x=%d, child exited with %d\\n", x, WEXITSTATUS(status));
    return 0;
}`,
    },
  },
  {
    no: '03',
    title: 'Inter-process communication',
    aim: 'Compare message passing with shared memory, and blocking with non-blocking calls.',
    prerequisites: ['Lab 01', 'System calls'],
    theory: [
      'Processes have separate address spaces, so they need help from the kernel to exchange data.',
      'With message passing the kernel copies each message from the sender to a bounded buffer and from there to the receiver. send() blocks when the buffer is full, receive() when it is empty.',
      'With shared memory both processes map the same frames. Afterwards the kernel is not involved in the transfer, and synchronisation becomes the programmer’s job.',
    ],
    algorithm: [
      'send(m): if the buffer is full, block; otherwise copy m in and wake a receiver.',
      'receive(): if the buffer is empty, block; otherwise copy a message out and wake a sender.',
      'Non-blocking variants return an error where these would block.',
    ],
    pseudocode: `sender:                     receiver:
  for item in items:          repeat:
    send(channel, item)         item = receive(channel)
                                process(item)`,
    tools: [
      { type: 'scenario', id: 'message-passing' },
      { type: 'scenario', id: 'shared-memory' },
      { type: 'scenario', id: 'nonblocking' },
    ],
    setup:
      'A fast sender and a slow receiver. The channel holds two messages. Each system call costs 1 ms, so its price is visible.',
    steps: [
      'Step until the sender blocks. How many messages are in the channel?',
      'Count the system calls of the first two simulations.',
      'In the third, look for send() = 0. What happened to that message?',
    ],
    output: [
      {
        text: 'Message passing moves four values with 8 system calls.',
        holds: () => finalView('message-passing').counters.syscalls === 8,
      },
      {
        text: 'Shared memory needs 16 for the same four values, all of them for semaphores.',
        holds: () => finalView('shared-memory').counters.syscalls === 16,
      },
      {
        text: 'With non-blocking sends the sender never waits, some messages are lost, and the receiver stays blocked at the end.',
        holds: () => {
          const v = finalView('nonblocking');
          return (
            v.processes.some((p) => p.name === 'sender' && p.blocked === 0) &&
            v.processes.some(
              (p) => p.name === 'receiver' && p.state === 'WAITING',
            )
          );
        },
      },
    ],
    explanation:
      'Shared memory is often called the fast method. For four tiny values it is not: the semaphores cost more calls than the messages. It pays off when each exchange moves a lot of data, because the copy is what it saves.',
    mistakes: [
      'Assuming that shared memory synchronises itself.',
      'Ignoring the return value of a non-blocking send.',
      'Expecting a pipe to preserve message boundaries. A pipe is a byte stream.',
    ],
    viva: [
      [
        'Which is faster, shared memory or message passing?',
        'Shared memory for large or frequent data, since it avoids copies. For small messages the synchronisation calls can cost more than the copies.',
      ],
      [
        'What happens on a read from an empty pipe?',
        'The reader blocks until data arrives, or gets end-of-file if no writer is left.',
      ],
      [
        'What is the difference between a pipe and a named pipe?',
        'A pipe is inherited by related processes. A named pipe has a name in the file system, so unrelated processes can open it.',
      ],
      [
        'Why bound the buffer?',
        'Memory is finite, and blocking a fast sender (back-pressure) keeps it from running ahead without limit.',
      ],
      [
        'Is a signal a good way to transfer data?',
        'No. It carries only its number and can arrive at any point. It is meant for notification.',
      ],
    ],
    exercise:
      'With a channel of capacity 1, when does the sender block for the first time? Work it out on paper, then compare with capacity 2 in the simulation.',
    code: {
      lang: 'c',
      text: `#include <stdio.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

int main(void) {
    int fd[2];
    if (pipe(fd) < 0) { perror("pipe"); return 1; }
    if (fork() == 0) {
        close(fd[1]);                 /* the reader must not hold the write end */
        char buf[64];
        ssize_t n;
        while ((n = read(fd[0], buf, sizeof buf)) > 0)
            fwrite(buf, 1, (size_t)n, stdout);
        return 0;                     /* read returned 0: end of file */
    }
    close(fd[0]);
    const char *msg = "hello through the kernel\\n";
    if (write(fd[1], msg, strlen(msg)) < 0) perror("write");
    close(fd[1]);                     /* otherwise the reader waits forever */
    wait(NULL);
    return 0;
}`,
    },
  },
  {
    no: '04',
    title: 'Threads and shared memory',
    aim: 'See what threads share, what each keeps for itself, and why switching between them is cheaper.',
    prerequisites: ['Lab 01', 'Page tables, in outline'],
    theory: [
      'Threads of one process share code, data, heap and open files. Each has its own program counter, registers and stack.',
      'A switch between two threads of one process keeps the same page table, so cached address translations stay valid. A switch to another process usually flushes them.',
      'Sharing is convenient and dangerous: two threads that update the same variable need synchronisation. A fault in one thread ends the process with all its threads.',
    ],
    algorithm: [
      'Create a thread control block with its own stack and registers.',
      'Schedule threads, not processes.',
      'On a switch, change the page table only if the process changes.',
    ],
    pseudocode: `switchTo(next):
    save(current.registers)
    if next.process != current.process:
        loadPageTable(next.process)
        flushTLB()
    load(next.registers)`,
    tools: [{ type: 'scenario', id: 'threads-vs-processes' }],
    setup:
      'One process with two threads runs next to a separate single-threaded process. All three do the same work on two pages.',
    steps: [
      'Watch the page faults. Does the second thread fault on a page that the first has already loaded?',
      'Find a switch inside the process and one between processes. Which one is followed by TLB misses?',
      'Compare the registers of the two threads.',
    ],
    output: [
      {
        text: 'There are two entries in the process table, but three threads.',
        holds: () => {
          const v = finalView('threads-vs-processes');
          return (
            v.processes.length === 2 &&
            v.processes.reduce((a, p) => a + p.threads.length, 0) === 3
          );
        },
      },
      { text: 'Switches happen between threads as well as between processes.' },
    ],
    explanation:
      'The two threads use one page table and one set of frames. The separate process needs its own copy of both, and pays for its translations again after every switch to it.',
    mistakes: [
      'Saying that threads share a stack.',
      'Assuming that threads make a program faster on one core. They help when some block, or when there are several cores.',
      'Confusing browser Web Workers with threads. Workers have separate memory unless they use a SharedArrayBuffer.',
    ],
    viva: [
      [
        'What does each thread own?',
        'Thread ID, program counter, registers, stack and scheduling state.',
      ],
      [
        'Why is a thread switch cheaper than a process switch?',
        'The address space stays, so neither the page table nor the TLB has to change, and the caches remain useful.',
      ],
      [
        'What is the weakness of pure user-level threads?',
        'The kernel sees one thread. If it blocks in a system call, all of them stop, and they cannot use several cores.',
      ],
      [
        'When would you prefer processes?',
        'For isolation. A crash or a compromise stays inside one process, which is why browsers put sites in separate processes.',
      ],
      [
        'Can one thread read another thread’s stack?',
        'Technically yes, because the address space is shared, given a pointer. The stacks are private by convention, not by protection.',
      ],
    ],
    exercise:
      'Predict the number of page faults if the two threads were two separate processes. Which column of the memory view would change?',
    code: {
      lang: 'c',
      text: `#include <pthread.h>
#include <stdio.h>

static int shared = 0;                 /* one copy for the whole process */

static void *work(void *arg) {
    int local = *(int *)arg;           /* one copy per thread, on its stack */
    shared = local;                    /* a data race if both threads do this */
    printf("thread %d: &shared=%p &local=%p\\n", local, (void *)&shared, (void *)&local);
    return NULL;
}

int main(void) {
    pthread_t t;
    int id = 1;
    pthread_create(&t, NULL, work, &id);
    pthread_join(t, NULL);             /* wait before starting the next: no race here */
    id = 2;
    pthread_create(&t, NULL, work, &id);
    pthread_join(t, NULL);
    return 0;
}`,
    },
  },
  {
    no: '05',
    title: 'Race condition',
    aim: 'Lose an update on purpose, explain the interleaving that causes it, and measure how many schedules are affected.',
    prerequisites: ['Lab 04'],
    theory: [
      'A race condition exists when the result depends on the order in which threads access shared data and at least one of them writes.',
      'counter++ looks like one step but is three: read into a register, add, write back. A switch between read and write lets another thread work with a stale value.',
      'Races are hard to test for because most runs may look fine. Here you choose the schedule, so the failure is repeatable.',
    ],
    algorithm: [
      'T1 reads counter into its register.',
      'T2 reads the same old value, adds and writes.',
      'T1 adds to its stale copy and writes, which erases the update of T2.',
    ],
    pseudocode: `shared counter = 0
thread:
    r = counter
    r = r + 1
    counter = r`,
    tools: [{ type: 'sync', lab: 'race' }],
    setup: 'Two threads, one increment each, no protection.',
    steps: [
      'Run T1 once so that it holds the value 0.',
      'Run T2 three times. The counter is 1.',
      'Finish T1. The counter is still 1.',
      'Search all interleavings and compare the numbers.',
      'Choose Mutex and search again.',
    ],
    output: [
      {
        text: 'Of the 20 possible schedules, 18 lose an update and only 2 give the correct result 2.',
        holds: () => {
          const o = Object.fromEntries(
            explore(raceProblem('none')).outcomes.map((x) => [
              x.outcome,
              x.schedules,
            ]),
          );
          return o['counter = 1'] === 18n && o['counter = 2'] === 2n;
        },
      },
      {
        text: 'With a mutex every schedule ends with 2.',
        holds: () => {
          const e = explore(raceProblem('mutex'));
          return (
            e.complete &&
            e.outcomes.length === 1 &&
            e.outcomes[0].outcome === 'counter = 2'
          );
        },
      },
    ],
    explanation:
      'Only the two schedules that run one thread completely before the other are correct. On a real machine the window is a few nanoseconds, so the wrong 90% of schedules occur rarely, which is worse: the bug survives testing.',
    mistakes: [
      'Believing that a single line of C is atomic.',
      'Using volatile as a fix. It stops the compiler from caching the value; it does not make the update atomic.',
      'Concluding from a few correct runs that the program is correct.',
    ],
    viva: [
      [
        'What are the conditions for a data race?',
        'Two threads access the same location, at least one writes, and nothing orders the accesses.',
      ],
      [
        'With two threads and one increment each, what results are possible?',
        '1 or 2. In general, n unprotected increments split over two threads can give far less than n.',
      ],
      [
        'Name three ways to fix it.',
        'A mutex around the update, an atomic read-modify-write instruction, or giving each thread its own counter and adding them at the end.',
      ],
      [
        'Can a race occur on a single core?',
        'Yes. A preemption between read and write is enough.',
      ],
      [
        'Why does printing often make a race disappear?',
        'Printing takes time and internal locks, which changes the timing. Such bugs are called heisenbugs.',
      ],
    ],
    exercise:
      'With two increments per thread, find a schedule that ends with counter = 2 instead of 4. Then look for one that gives 1, or argue that it cannot happen.',
    code: {
      lang: 'c',
      text: `#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>

#define N 1000000
static long plain = 0;                 /* undefined behaviour below: a data race */
static atomic_long safe = 0;

static void *work(void *unused) {
    (void)unused;
    for (int i = 0; i < N; i++) {
        plain++;
        atomic_fetch_add(&safe, 1);
    }
    return NULL;
}

int main(void) {
    pthread_t a, b;
    pthread_create(&a, NULL, work, NULL);
    pthread_create(&b, NULL, work, NULL);
    pthread_join(a, NULL);
    pthread_join(b, NULL);
    printf("plain=%ld safe=%ld expected=%d\\n", plain, atomic_load(&safe), 2 * N);
    return 0;
}`,
    },
  },
  {
    no: '06',
    title: 'The critical section problem',
    aim: 'State the three requirements for a solution and find the flaw in an obvious but wrong one.',
    prerequisites: ['Lab 05'],
    theory: [
      'A critical section is code that touches shared data and must not run in two threads at once. Around it lie an entry section, an exit section and the remainder.',
      'A solution needs mutual exclusion (at most one inside), progress (if nobody is inside, somebody who wants to enter gets in, and only those competing decide who) and bounded waiting (a limit on how often others overtake you).',
      'A shared flag that says "busy" does not work by itself, because testing it and setting it are separate steps.',
    ],
    algorithm: [
      'Entry: obtain the right to enter, or wait.',
      'Critical section: use the shared data, briefly.',
      'Exit: give the right back and let a waiter in.',
      'Remainder: everything else.',
    ],
    pseudocode: `# broken
while busy: pass        # both threads can get past this line ...
busy = true             # ... before either reaches this one
critical()
busy = false`,
    tools: [{ type: 'sync', lab: 'critical' }],
    setup: 'Two processes with the entry protocol “check a flag, then set it”.',
    steps: [
      'Let P0 read the flag and pass the test, but not set it.',
      'Do the same with P1.',
      'Continue both. How many are inside?',
      'Search all interleavings and replay the shortest violation.',
      'Switch to the mutex and search again.',
    ],
    output: [
      {
        text: 'The broken flag lets both processes in. The shortest schedule for that has 6 steps.',
        holds: () =>
          explore(criticalSectionProblem('broken-flag')).violation?.schedule
            .length === 6,
      },
      {
        text: 'With the mutex no reachable state has two processes inside.',
        holds: () => {
          const e = explore(criticalSectionProblem('mutex'));
          return e.complete && !e.violation && !e.deadlock;
        },
      },
    ],
    explanation:
      'The flag protocol moves the race from the data to the flag. The test and the set have to happen as one step. Hardware offers this as test-and-set or compare-and-swap, and mutexes are built on such instructions.',
    mistakes: [
      'Checking only mutual exclusion. A protocol that never admits anyone satisfies it.',
      'Keeping I/O or long computations inside the critical section.',
      'Forgetting the exit section on an error path.',
    ],
    viva: [
      [
        'State the three requirements.',
        'Mutual exclusion, progress and bounded waiting.',
      ],
      [
        'Which requirement does strict alternation violate?',
        'Progress. A process that does not want to enter can keep the other one out when it is its turn.',
      ],
      [
        'Why not disable interrupts?',
        'User programs must not be allowed to, it does nothing on other cores, and long sections would lose device events. Kernels use it only briefly.',
      ],
      [
        'What does test-and-set do?',
        'It writes true to a location and returns the old value in one indivisible step. Whoever gets false back has entered.',
      ],
      [
        'When is a spinlock better than a sleeping mutex?',
        'When the wait is shorter than two context switches and the holder runs on another core.',
      ],
    ],
    exercise:
      'Write the entry section with a test-and-set instruction. Which of the three requirements does your solution still not guarantee?',
    code: {
      lang: 'c',
      text: `#include <stdatomic.h>
#include <stdio.h>

static atomic_flag busy = ATOMIC_FLAG_INIT;

static void enter(void) {
    /* Test and set in ONE step. Returns the previous value. */
    while (atomic_flag_test_and_set_explicit(&busy, memory_order_acquire))
        ;                              /* spin */
}

static void leave(void) {
    atomic_flag_clear_explicit(&busy, memory_order_release);
}

int main(void) {
    enter();
    puts("in the critical section");
    leave();
    return 0;
}`,
    },
  },
];
