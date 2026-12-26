import {
  checkSafety,
  requestResources,
  safeSequences,
  type BankerState,
} from '../../kernel/deadlock/BankersAlgorithm';
import {
  runFileOps,
  accessCost,
  type FileOp,
} from '../../kernel/filesystem/AllocationLab';
import { simulateDisk } from '../../kernel/io/DiskScheduler';
import type { DiskAlgorithmId } from '../../kernel/core/SystemConfig';
import {
  allocate,
  compact,
  createContiguous,
  release,
  type FitStrategy,
} from '../../kernel/memory/ContiguousAllocation';
import {
  findBelady,
  parseReferenceString,
  simulateReplacement,
} from '../../kernel/memory/PageReplacement';
import { explore } from '../../kernel/synchronization/ConcurrencyVM';
import { diningProblem } from '../../kernel/synchronization/Problems';
import { avgWait, finalView } from './facts';
import type { Lab } from './types';

const BANK: BankerState = {
  available: [3, 3, 2],
  allocation: [
    [0, 1, 0],
    [2, 0, 0],
    [3, 0, 2],
    [2, 1, 1],
    [0, 0, 2],
  ],
  max: [
    [7, 5, 3],
    [3, 2, 2],
    [9, 0, 2],
    [2, 2, 2],
    [4, 3, 3],
  ],
};
const STRING = parseReferenceString('7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1');
const BELADY = parseReferenceString('1 2 3 4 1 2 5 1 2 3 4 5');
const moved = (a: DiskAlgorithmId) =>
  simulateDisk(a, {
    requests: [98, 183, 37, 122, 14, 124, 65, 67].map((cylinder) => ({
      cylinder,
    })),
    head: 53,
    direction: 1,
    min: 0,
    max: 199,
  }).totalMovement;

// leaves holes of 90, 60 and 324 KB
const holes = () => {
  let s = createContiguous(1024, 1);
  for (const [id, size] of [
    ['A', 180],
    ['B', 90],
    ['C', 240],
    ['D', 60],
    ['E', 130],
  ] as const) {
    const r = allocate(s, id, size, 'first');
    if (r.ok) s = r.state;
  }
  return release(release(s, 'B'), 'D');
};
const place = (f: FitStrategy, size: number) => {
  const r = allocate(holes(), 'X', size, f);
  return r.ok ? r.state.blocks.find((b) => b.owner === 'X')!.start : null;
};
const DISK: FileOp[] = [
  { type: 'create', name: 'notes', blocks: 6 },
  { type: 'create', name: 'photo', blocks: 10 },
  { type: 'create', name: 'log', blocks: 5 },
  { type: 'create', name: 'song', blocks: 9 },
  { type: 'delete', name: 'notes' },
  { type: 'delete', name: 'log' },
  { type: 'create', name: 'video', blocks: 24 },
];

export const PART3: Lab[] = [
  {
    no: '13',
    title: "Banker's algorithm",
    aim: 'Decide whether a state is safe, find a safe sequence, and judge a resource request.',
    prerequisites: ['Lab 12'],
    theory: [
      'Avoidance needs information in advance: every process declares the maximum it may ever need.',
      'A state is safe if there is an order in which all processes can finish even if each asks for its full maximum. An unsafe state is not a deadlock; it only means that the system can no longer rule one out.',
      'A request is granted only if the state after granting it is still safe.',
    ],
    algorithm: [
      'Need = Max − Allocation, Work = Available.',
      'Find an unfinished process with Need ≤ Work.',
      'Add its Allocation to Work, mark it finished, and repeat.',
      'All finished: safe. For a request, first pretend to grant it, then run these steps.',
    ],
    pseudocode: `safe():
  work = available
  while exists i: not finish[i] and need[i] <= work:
      work += allocation[i]; finish[i] = true
  return all(finish)

request(i, r):
  if r > need[i]: error
  if r > available: wait
  pretend to grant
  if not safe(): roll back and wait`,
    tools: [{ type: 'deadlock', tab: 'banker' }],
    setup: 'Load “Five processes, safe”. Available is (3, 3, 2).',
    steps: [
      'Compute Need yourself before you look at the matrix.',
      'Step through the safety algorithm.',
      'Enter a different safe sequence and check it.',
      'Request (1, 0, 2) for P1. Then load the state again and request (3, 3, 0) for P4.',
    ],
    output: [
      {
        text: 'The state is safe. P1 → P3 → P0 → P2 → P4 is one sequence, and there are 16 in total.',
        holds: () =>
          checkSafety(BANK).sequence.join() === '1,3,0,2,4' &&
          safeSequences(BANK).sequences.length === 16,
      },
      {
        text: 'P1 asking for (1, 0, 2) is granted.',
        holds: () => requestResources(BANK, 1, [1, 0, 2]).kind === 'granted',
      },
      {
        text: 'P4 asking for (3, 3, 0) is refused because the result would be unsafe, although the resources are free.',
        holds: () => requestResources(BANK, 4, [3, 3, 0]).kind === 'unsafe',
      },
    ],
    explanation:
      'Any process that fits now can go first without harm, because finishing only increases Work. That is why the greedy choice is safe and why many sequences may be valid.',
    mistakes: [
      'Comparing Max instead of Need with Work.',
      'Adding Need instead of Allocation to Work.',
      'Marking a different safe sequence as wrong.',
      'Calling an unsafe state a deadlock.',
    ],
    viva: [
      [
        'Why is it called the banker’s algorithm?',
        'A banker lends only if some order of repayments still covers every customer’s full credit line.',
      ],
      [
        'What is its complexity?',
        'O(m · n²) for n processes and m resource types: up to n rounds, each scanning n processes over m types.',
      ],
      [
        'Why is it rarely used in general-purpose systems?',
        'Processes do not know their maxima, their number changes, and running it for each request costs time.',
      ],
      [
        'Does an unsafe state always end in deadlock?',
        'No. Processes may release resources early or never ask for their maximum.',
      ],
      [
        'What is the difference between avoidance and prevention?',
        'Prevention forbids one of the four conditions by design. Avoidance allows all of them but refuses requests that lead to unsafe states.',
      ],
    ],
    exercise:
      'Change Available until the state just becomes unsafe. Which single unit matters most?',
    code: {
      lang: 'python',
      text: `def safe_sequence(available, allocation, maximum):
    n = len(allocation)
    need = [[m - a for m, a in zip(maximum[i], allocation[i])] for i in range(n)]
    work, done, order = available[:], [False] * n, []
    while len(order) < n:
        for i in range(n):
            if not done[i] and all(x <= w for x, w in zip(need[i], work)):
                work = [w + a for w, a in zip(work, allocation[i])]
                done[i] = True
                order.append(i)
                break
        else:
            return None  # nobody can be guaranteed to finish
    return order


allocation = [[0, 1, 0], [2, 0, 0], [3, 0, 2], [2, 1, 1], [0, 0, 2]]
maximum = [[7, 5, 3], [3, 2, 2], [9, 0, 2], [2, 2, 2], [4, 3, 3]]
print(safe_sequence([3, 3, 2], allocation, maximum))  # [1, 3, 0, 2, 4]
`,
    },
  },
  {
    no: '14',
    title: 'Deadlock prevention',
    aim: 'Match each prevention strategy to the condition it removes and to the price it costs.',
    prerequisites: ['Lab 11', 'Lab 12'],
    theory: [
      'Four conditions must hold together for a deadlock: mutual exclusion, hold and wait, no preemption and circular wait. Removing any one of them makes deadlock impossible.',
      'Spooling removes mutual exclusion for devices such as printers. Requesting everything at once removes hold and wait. Taking resources away removes no preemption. A global order removes circular wait.',
      'In practice, lock ordering is by far the most common, because it costs nothing at run time.',
    ],
    algorithm: [
      'Number all resources.',
      'Every thread acquires in increasing order.',
      'If it needs a lower number later, it must release the higher ones first.',
    ],
    pseudocode: `transfer(from, to, amount):
    first, second = sortById(from, to)
    lock(first); lock(second)
    from.balance -= amount
    to.balance += amount
    unlock(second); unlock(first)`,
    tools: [
      { type: 'deadlock', tab: 'prevention' },
      { type: 'scenario', id: 'deadlock' },
    ],
    setup:
      'Four processes in a ring share four resources. Below, two processes take two locks in opposite order.',
    steps: [
      'Search all interleavings and compare the results.',
      'For each strategy, name the condition that no longer holds.',
      'In the second simulation, find the moment from which deadlock can no longer be avoided.',
    ],
    output: [
      {
        text: 'Only the version without prevention can deadlock.',
        holds: () =>
          explore(diningProblem(4, 1, 'naive')).deadlock !== null &&
          (['ordered', 'waiter', 'limited'] as const).every(
            (x) => explore(diningProblem(4, 1, x)).deadlock === null,
          ),
      },
      {
        text: 'alice and bob end up waiting for each other, and the CPU is idle.',
        holds: () => finalView('deadlock').deadlock?.length === 2,
      },
    ],
    explanation:
      'With an order, every wait goes from a lower to a higher number. A cycle would need one step back down, which nobody ever takes.',
    mistakes: [
      'Ordering locks by the position of the argument instead of by a global number.',
      'Releasing and retrying without a random delay, which can cause a livelock.',
      'Confusing prevention with avoidance.',
    ],
    viva: [
      [
        'How does two-phase locking relate to this?',
        'It guarantees serialisable transactions but permits deadlock, so databases combine it with detection and rollback.',
      ],
      [
        'Which condition does trylock with release attack?',
        'Hold and wait, or no preemption, depending on how you see it: the thread gives up what it holds.',
      ],
      [
        'Why is preemption possible for the CPU but not for a mutex?',
        'The state of a CPU can be saved and restored. Data behind a mutex may be half-changed.',
      ],
      [
        'What is the drawback of requesting all resources at the start?',
        'Low utilisation, because resources are held long before use, and possible starvation of processes that need many.',
      ],
      [
        'How do kernels enforce lock order?',
        'By documented ranks and by tools such as lockdep in Linux, which reports orders that could form a cycle.',
      ],
    ],
    exercise:
      'A program must lock three accounts that are only known at run time. Write the locking code and argue that it cannot deadlock.',
    code: {
      lang: 'python',
      text: `import threading


class Account:
    def __init__(self, number, balance):
        self.number, self.balance, self.lock = number, balance, threading.Lock()


def transfer(source, target, amount):
    first, second = sorted((source, target), key=lambda a: a.number)
    with first.lock, second.lock:  # same global order in every thread
        source.balance -= amount
        target.balance += amount


a, b = Account(1, 1000), Account(2, 1000)
threads = [threading.Thread(target=transfer, args=(a, b, 1)) for _ in range(50)]
threads += [threading.Thread(target=transfer, args=(b, a, 1)) for _ in range(50)]
for t in threads:
    t.start()
for t in threads:
    t.join()
print(a.balance, b.balance)  # 1000 1000
`,
    },
  },
  {
    no: '15',
    title: 'CPU scheduling',
    aim: 'Compute waiting, turnaround and response time for several policies and explain why each choice was made.',
    prerequisites: ['Lab 01'],
    theory: [
      'The scheduler picks one ready process. Non-preemptive policies wait until the process blocks or ends; preemptive ones can interrupt it.',
      'Shortest job first gives the lowest average waiting time among non-preemptive policies when all jobs arrive together. Its preemptive form, SRTF, is optimal with different arrival times. Both need burst lengths, which real systems can only estimate.',
      'Round Robin gives everyone a turn of one quantum. It responds quickly but tends to raise turnaround.',
    ],
    algorithm: [
      'At each decision point, collect the ready processes.',
      'Compare them by the criterion of the policy.',
      'Dispatch the best and, for Round Robin, set a timer.',
      'On completion, block or timer interrupt, decide again.',
    ],
    pseudocode: `on event:
    if running and mustPreempt(running): readyQueue.add(running)
    if cpu is free:
        p = argmin(readyQueue, criterion)
        run(p, quantum)`,
    tools: [{ type: 'cpu' }],
    setup:
      'Load “Textbook: four staggered jobs”: bursts 8, 4, 9, 5 with arrivals 0, 1, 2, 3.',
    steps: [
      'Draw the FCFS chart by hand, then compare.',
      'Switch to SRTF. At which time is P1 interrupted, and why?',
      'Open Compare policies and find a measure for which the winner changes.',
      'Open Quantum sweep. Where does Round Robin become FCFS?',
    ],
    output: [
      {
        text: 'Average waiting time: FCFS 8.75, SJF 7.75, SRTF 6.5, Round Robin with quantum 3 gives 13.5 ms.',
        holds: () =>
          avgWait('fcfs') === 8.75 &&
          avgWait('sjf') === 7.75 &&
          avgWait('srtf') === 6.5 &&
          avgWait('rr') === 13.5,
      },
      {
        text: 'With a quantum of 9 or more, Round Robin equals FCFS.',
        holds: () => avgWait('rr', 9) === avgWait('fcfs'),
      },
    ],
    explanation:
      'Round Robin has the worst average waiting time here, and it is still what interactive systems build on, because users notice response time and not the average.',
    mistakes: [
      'Including processes that have not arrived yet.',
      'Forgetting that a new arrival enters the queue before the process whose quantum ends at the same instant (the convention used here).',
      'Subtracting only the burst when a process also does I/O.',
    ],
    viva: [
      [
        'What is the convoy effect?',
        'Short jobs wait behind a long one under FCFS, which leaves devices idle and raises the average wait.',
      ],
      [
        'How does a system estimate the next CPU burst?',
        'By exponential averaging: new estimate = α × last burst + (1 − α) × old estimate.',
      ],
      [
        'What happens with a very small quantum?',
        'The CPU spends a large share of its time on context switches.',
      ],
      [
        'How does aging help?',
        'The priority of a waiting process rises with time, so it eventually runs. That prevents starvation.',
      ],
      [
        'How does a multilevel feedback queue find short jobs?',
        'New jobs start at the top. A job that uses its whole quantum moves down, so short jobs finish at high priority without being announced.',
      ],
    ],
    exercise:
      'Find arrival times and bursts for which SJF is worse than SRTF by at least 5 ms on average.',
    code: {
      lang: 'python',
      text: `from collections import deque


def round_robin(jobs, quantum):
    """jobs: list of (name, arrival, burst), sorted by arrival. Returns completion times."""
    left = {name: burst for name, _, burst in jobs}
    waiting, queue, now, done = deque(jobs), deque(), 0, {}
    while waiting or queue:
        while waiting and waiting[0][1] <= now:
            queue.append(waiting.popleft()[0])
        if not queue:
            now = waiting[0][1]
            continue
        name = queue.popleft()
        run = min(quantum, left[name])
        now += run
        left[name] -= run
        while waiting and waiting[0][1] <= now:  # arrivals first ...
            queue.append(waiting.popleft()[0])
        if left[name]:
            queue.append(name)  # ... then the preempted job
        else:
            done[name] = now
    return done


print(round_robin([("P1", 0, 24), ("P2", 0, 3), ("P3", 0, 3)], 4))
# {'P2': 7, 'P3': 10, 'P1': 30}
`,
    },
  },
  {
    no: '16',
    title: 'Contiguous memory allocation',
    aim: 'Place processes with first, best, worst and next fit, and tell internal from external fragmentation.',
    prerequisites: ['Addresses and sizes in KB'],
    theory: [
      'Each process gets one contiguous block. When processes leave, holes remain.',
      'External fragmentation: enough memory is free, but no single hole is large enough. Internal fragmentation: the block is larger than the request, for example because of a fixed allocation unit.',
      'Compaction moves blocks together. It costs copying and works only if addresses are relocated at run time.',
    ],
    algorithm: [
      'First fit: the first hole that is large enough.',
      'Best fit: the smallest such hole.',
      'Worst fit: the largest hole.',
      'Next fit: like first fit, but continue from the last position.',
      'On release, merge the block with free neighbours.',
    ],
    pseudocode: `allocate(size):
    h = choose(hole for hole in holes if hole.size >= size)
    if h is None: fail
    split h into block(size) + hole(h.size - size)

free(b):
    mark b free
    merge with free neighbours`,
    tools: [{ type: 'memory', tab: 'contiguous' }],
    setup:
      'The map starts with holes of 90, 60 and 324 KB at addresses 180, 510 and 700.',
    steps: [
      'Allocate 50 KB with each strategy (use Undo in between) and note the address.',
      'Make requests until one is refused although enough memory is free in total.',
      'Compact and try again.',
      'Set the allocation unit to 64 KB and watch internal fragmentation.',
    ],
    output: [
      {
        text: 'A request of 50 KB goes to address 180 with first fit, 510 with best fit and 700 with worst fit.',
        holds: () =>
          place('first', 50) === 180 &&
          place('best', 50) === 510 &&
          place('worst', 50) === 700,
      },
      {
        text: 'A request of 400 KB is refused with 474 KB free. After compaction it fits.',
        holds: () => {
          const s = holes();
          const free = s.blocks
            .filter((b) => !b.owner)
            .reduce((a, b) => a + b.size, 0);
          return (
            free === 474 &&
            !allocate(s, 'X', 400, 'first').ok &&
            allocate(compact(s).state, 'X', 400, 'first').ok
          );
        },
      },
    ],
    explanation:
      'Best fit sounds ideal but leaves slivers that nobody can use. In measurements first fit is usually as good and faster. Paging solves external fragmentation by giving up on contiguity.',
    mistakes: [
      'Ignoring that a hole shrinks after each allocation.',
      'Forgetting to merge neighbouring holes.',
      'Counting the free holes themselves as internal fragmentation.',
    ],
    viva: [
      [
        'What is the 50-percent rule?',
        'With first fit, about half as many holes as allocated blocks appear, so roughly a third of memory may be unusable.',
      ],
      [
        'Does paging have external fragmentation?',
        'No, any free frame fits any page. It has internal fragmentation, half a page per process on average.',
      ],
      [
        'What do base and limit registers do?',
        'The limit register checks each logical address and the base register is added to it. That gives protection and relocation.',
      ],
      [
        'Why is compaction expensive?',
        'It copies memory and stops the affected processes, and it needs run-time relocation.',
      ],
      [
        'How does the buddy system merge so quickly?',
        'The address of the buddy is start XOR size, so one lookup tells whether the two can merge.',
      ],
    ],
    exercise:
      'Find a request sequence that first fit serves completely but best fit does not.',
    code: {
      lang: 'python',
      text: `def place(holes, size, strategy):
    """holes: list of (start, size) in address order. Returns the chosen start or None."""
    fitting = [h for h in holes if h[1] >= size]
    if not fitting:
        return None
    if strategy == "first":
        return fitting[0][0]
    if strategy == "best":
        return min(fitting, key=lambda h: h[1])[0]
    return max(fitting, key=lambda h: h[1])[0]  # worst


holes = [(180, 90), (510, 60), (700, 324)]
for s in ("first", "best", "worst"):
    print(s, place(holes, 50, s))  # 180, 510, 700
`,
    },
  },
  {
    no: '17',
    title: 'Paging and virtual memory',
    aim: 'Translate addresses, follow a page fault from the trap to the retried instruction, and recognise thrashing.',
    prerequisites: ['Lab 16', 'Binary numbers'],
    theory: [
      'Virtual memory is divided into pages and physical memory into frames of the same size. The page table maps one to the other, so a process need not be contiguous.',
      'With demand paging a page is loaded only when it is first used. An access to a page that is not resident causes a page fault, which the kernel handles: it finds a frame, reads the page and retries the instruction.',
      'If processes together need more frames than exist, they fault all the time and the CPU is idle while the disk works. That is thrashing.',
    ],
    algorithm: [
      'Look in the TLB. On a hit, use the frame.',
      'On a miss, read the page table entry.',
      'If it is not present, trap: choose a frame, write back the victim if it is dirty, read the page.',
      'Update the page table and retry the instruction.',
    ],
    pseudocode: `access(v):
    page, offset = divmod(v, PAGE_SIZE)
    if page in tlb: return tlb[page] * PAGE_SIZE + offset
    entry = pageTable[page]
    if not entry.present:
        frame = freeFrame() or evict()
        block(self); disk.read(page, frame)   # others run meanwhile
        entry.frame, entry.present = frame, true
        retry
    tlb.add(page, entry.frame)
    return entry.frame * PAGE_SIZE + offset`,
    tools: [
      { type: 'scenario', id: 'demand-paging' },
      { type: 'scenario', id: 'thrashing' },
    ],
    setup:
      'Two processes need eight pages in five frames. The second simulation runs five processes in six frames.',
    steps: [
      'Step to the first page fault. What state does the process enter, and who runs next?',
      'Watch the instruction being retried after the disk interrupt.',
      'In the second simulation, compare the CPU bars with the length of the run.',
    ],
    output: [
      {
        text: 'The first run has 8 faults in 18 references and evicts 2 pages.',
        holds: () => {
          const c = finalView('demand-paging').counters;
          return c.pageFaults === 8 && c.memoryRefs === 18 && c.evictions === 2;
        },
      },
      {
        text: 'The thrashing run faults on 48 of 50 references, and the CPU is busy for only 14% of the time.',
        holds: () => {
          const v = finalView('thrashing');
          return (
            v.counters.pageFaults === 48 &&
            v.counters.memoryRefs === 50 &&
            v.system.utilization > 0.13 &&
            v.system.utilization < 0.145
          );
        },
      },
    ],
    explanation:
      'Thrashing is a trap for a naive scheduler: it sees low CPU utilisation and admits more processes, which makes it worse. The cure is to give each process its working set or to suspend some processes.',
    mistakes: [
      'Treating a page fault as an error. It is an error only if the page does not belong to the process.',
      'Adding the page number to the frame number.',
      'Forgetting that the instruction is executed again after the fault.',
    ],
    viva: [
      [
        'What is in a page table entry?',
        'Frame number, present bit, dirty bit, referenced bit and protection bits.',
      ],
      [
        'Why do real systems use multilevel page tables?',
        'A flat table for a large address space would be mostly empty. With several levels, unused parts need no table at all.',
      ],
      [
        'What does the dirty bit save?',
        'A disk write. An unmodified page can be dropped because its copy on disk is still valid.',
      ],
      [
        'What is a working set?',
        'The pages a process has used in its last Δ references. If it fits in memory, faults are rare.',
      ],
      [
        'How does the TLB depend on the process?',
        'Entries belong to one address space. On a switch they are flushed, or tagged with an address space identifier.',
      ],
    ],
    exercise:
      'A machine has 4 KB pages and 32-bit addresses. How large is a flat page table with 4-byte entries? Why is that a problem with 100 processes?',
    code: {
      lang: 'c',
      text: `#include <stdio.h>

#define PAGE_SIZE 1024u

/* Returns the physical address, or -1 for a page fault, -2 for an illegal address. */
long translate(unsigned v, const int *table, unsigned pages) {
    unsigned page = v / PAGE_SIZE, offset = v % PAGE_SIZE;
    if (page >= pages) return -2;
    if (table[page] < 0) return -1;
    return (long)table[page] * PAGE_SIZE + offset;
}

int main(void) {
    const int table[] = { 3, 6, 5, -1 };
    printf("%ld\\n", translate(2500, table, 4));   /* page 2, offset 452: 5572 */
    printf("%ld\\n", translate(3100, table, 4));   /* -1: page fault */
    printf("%ld\\n", translate(9999, table, 4));   /* -2: not our memory */
    return 0;
}`,
    },
  },
  {
    no: '18',
    title: 'Page replacement',
    aim: 'Trace FIFO, LRU and Optimal by hand and produce Belady’s anomaly.',
    prerequisites: ['Lab 17'],
    theory: [
      'When every frame is full, a fault forces out a page. The best choice is the page that will not be needed for the longest time, but nobody knows the future.',
      'LRU assumes that the recent past predicts the near future. Exact LRU is costly, so systems approximate it with reference bits: second chance and clock.',
      'FIFO ignores use altogether. With FIFO, more frames can cause more faults. LRU and Optimal never behave this way because the pages kept with n frames are always a subset of those kept with n + 1.',
    ],
    algorithm: [
      'On a hit, update the bookkeeping (LRU) or do nothing (FIFO).',
      'On a fault with a free frame, load the page.',
      'Otherwise choose a victim by the policy, write it back if dirty, load the page.',
    ],
    pseudocode: `for page in references:
    if page in frames: hit(page); continue
    faults += 1
    if frames are full:
        victim = policy.choose(frames)
        if dirty[victim]: writeBack(victim)
        remove(victim)
    load(page)`,
    tools: [{ type: 'memory', tab: 'replacement' }],
    setup: 'The textbook string of 20 references with three frames.',
    steps: [
      'Fill in the table for LRU on paper, then step through it.',
      'Compare the three policies.',
      'Load Belady’s anomaly, choose FIFO, and change 3 frames to 4.',
      'Mark some references as writes and compare the write-backs.',
    ],
    output: [
      {
        text: 'With three frames: FIFO 15 faults, LRU 12, Optimal 9.',
        holds: () =>
          (['fifo', 'lru', 'optimal'] as const)
            .map((p) => simulateReplacement(STRING, 3, p).faults)
            .join() === '15,12,9',
      },
      {
        text: 'On the second string FIFO has 9 faults with 3 frames and 10 with 4.',
        holds: () => {
          const c = findBelady(BELADY, 5, 'fifo');
          return c.curve[2].faults === 9 && c.curve[3].faults === 10;
        },
      },
    ],
    explanation:
      'A policy whose resident set grows with the number of frames is called a stack algorithm, and it cannot show the anomaly. FIFO is not one.',
    mistakes: [
      'Resetting the load time of a page on a hit under FIFO.',
      'Breaking ties in Optimal at random and being confused by a different table. The number of faults stays the same.',
      'Not counting the first loads as faults.',
    ],
    viva: [
      [
        'Why can Optimal not be implemented?',
        'It needs the future reference string. It serves as a lower bound for comparison.',
      ],
      [
        'How does the clock algorithm work?',
        'A hand moves around the frames. A set reference bit is cleared and the page is spared; the first page with a clear bit is evicted.',
      ],
      [
        'How could exact LRU be implemented?',
        'With a time stamp or a stack update on every memory reference, which is too expensive without special hardware.',
      ],
      [
        'Why is LFU problematic?',
        'A page used heavily at the start keeps a high count although it is no longer needed. Counts have to decay.',
      ],
      [
        'What is the difference between global and local replacement?',
        'Global may take frames from any process and uses memory better. Local keeps one process from hurting another.',
      ],
    ],
    exercise:
      'Construct a string for which LRU does worse than FIFO with three frames. It exists, and it can be short.',
    code: {
      lang: 'python',
      text: `def faults(refs, frames, policy):
    memory, count = [], 0  # memory: victim first
    for page in refs:
        if page in memory:
            if policy == "lru":
                memory.remove(page)
                memory.append(page)
            continue
        count += 1
        if len(memory) == frames:
            memory.pop(0)
        memory.append(page)
    return count


belady = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5]
print([faults(belady, n, "fifo") for n in (3, 4)])  # [9, 10]: more memory, more faults
print([faults(belady, n, "lru") for n in (3, 4)])   # [10, 8]
`,
    },
  },
  {
    no: '19',
    title: 'Disk scheduling',
    aim: 'Compute head movement for six algorithms and weigh throughput against fairness.',
    prerequisites: ['Absolute differences'],
    theory: [
      'On a moving-head disk the arm must reach the right cylinder before data can be read. Seeks take milliseconds, so the order of service matters.',
      'SSTF takes the nearest request. It moves little but may ignore distant requests. SCAN and LOOK sweep back and forth. C-SCAN and C-LOOK serve in one direction only, which evens out the waits.',
      'None of this applies to solid-state drives. They have no arm, and any block takes about the same time.',
    ],
    algorithm: [
      'Collect the pending requests.',
      'Choose the next cylinder by the algorithm.',
      'Move, transfer, and choose again. New requests may have arrived.',
    ],
    pseudocode: `look(head, direction, pending):
    ahead = requests in direction from head
    if ahead is empty: direction = -direction; repeat
    return nearest(ahead)`,
    tools: [{ type: 'disk', tab: 'disk' }],
    setup:
      'Requests 98, 183, 37, 122, 14, 124, 65, 67 with the head at 53, moving up, on cylinders 0 to 199.',
    steps: [
      'Add up FCFS by hand.',
      'Predict the first three moves of SSTF.',
      'Compare SCAN with LOOK. Where does the difference come from?',
      'Change the direction to Down and compare again.',
      'Write 190@5 to let a request arrive later.',
    ],
    output: [
      {
        text: 'Total movement: FCFS 640, SSTF 236, SCAN 331, C-SCAN 382, LOOK 299, C-LOOK 322 cylinders.',
        holds: () =>
          (['fcfs', 'sstf', 'scan', 'cscan', 'look', 'clook'] as const)
            .map(moved)
            .join() === '640,236,331,382,299,322',
      },
    ],
    explanation:
      'Textbooks differ on whether SCAN runs to the last cylinder and whether the return sweep of C-SCAN counts. Here both do. State your convention in an exam; the number depends on it.',
    mistakes: [
      'Letting LOOK run to the end of the disk.',
      'Ignoring the initial direction.',
      'Applying these algorithms to an SSD.',
    ],
    viva: [
      [
        'What makes up the access time of a hard disk?',
        'Seek time, rotational delay and transfer time. Seek and rotation dominate for small requests.',
      ],
      [
        'Why can SSTF starve a request?',
        'New requests near the head are always closer than a distant one.',
      ],
      [
        'Why does C-SCAN give more uniform waits than SCAN?',
        'SCAN has just passed the cylinders near a turning point and visits them again soon, while the other end waits longest. C-SCAN treats all cylinders alike.',
      ],
      [
        'When does the algorithm hardly matter?',
        'When the queue rarely holds more than one request.',
      ],
      [
        'What do SSDs need instead?',
        'Parallel use of flash channels, few writes, and fairness between processes. Linux often uses “none” or simple deadline schedulers for them.',
      ],
    ],
    exercise: 'Find a set of eight requests for which FCFS is as good as SSTF.',
    code: {
      lang: 'python',
      text: `def sstf(requests, head):
    pending, order, moved = list(requests), [], 0
    while pending:
        nearest = min(pending, key=lambda c: abs(c - head))
        moved += abs(nearest - head)
        head = nearest
        pending.remove(nearest)
        order.append(nearest)
    return order, moved


print(sstf([98, 183, 37, 122, 14, 124, 65, 67], 53))
# ([65, 67, 37, 14, 98, 122, 124, 183], 236)
`,
    },
  },
  {
    no: '20',
    title: 'File allocation',
    aim: 'Compare contiguous, linked and indexed allocation by space, access cost and growth.',
    prerequisites: ['Lab 16', 'Lab 19'],
    theory: [
      'A file is a sequence of blocks. Contiguous allocation stores a start and a length, linked allocation a pointer in every block, indexed allocation a separate block of pointers.',
      'Contiguous files are fast to read and allow direct access but suffer from external fragmentation. Linked files use any free block but must be followed from the start. Indexed files allow direct access anywhere at the price of the index.',
      'Unix inodes combine ideas: some direct pointers for small files, then single, double and triple indirect blocks.',
    ],
    algorithm: [
      'Contiguous: search the free map for a run of n blocks.',
      'Linked: take any n free blocks and chain them.',
      'Indexed: take n free blocks plus one for the index.',
    ],
    pseudocode: `readBlock(file, i):
    contiguous: return disk[file.start + i]
    linked:     b = file.first
                repeat i times: b = next(b)
                return disk[b]
    indexed:    return disk[index(file)[i]]`,
    tools: [{ type: 'disk', tab: 'files' }],
    setup:
      'A disk of 48 blocks on which two deleted files have left gaps. 29 blocks are free.',
    steps: [
      'Create a file of 24 blocks under contiguous allocation.',
      'Do the same under linked and indexed allocation.',
      'Set “Part to read directly” to 8 and compare the reads.',
      'Compare the head travel for reading a whole file.',
    ],
    output: [
      {
        text: 'Contiguous allocation refuses the 24-block file, because the largest free run is 18. The other two accept it.',
        holds: () =>
          (['contiguous', 'linked', 'indexed'] as const)
            .map((s) =>
              runFileOps(DISK, s, 48).files.some((f) => f.name === 'video'),
            )
            .join() === 'false,true,true',
      },
      {
        text: 'Reaching part 8 takes 1 read with contiguous, 9 with linked and 2 with indexed allocation.',
        holds: () =>
          (['contiguous', 'linked', 'indexed'] as const)
            .map(
              (s) =>
                accessCost(
                  runFileOps(DISK, s, 48).files.find((f) => f.name === 'photo')!
                    .extent,
                  s,
                  8,
                ).directReads,
            )
            .join() === '1,9,2',
      },
    ],
    explanation:
      'FAT is linked allocation with all pointers moved into one table that is kept in memory, so following a chain needs no disk reads. Extents, used by ext4 and NTFS, are a list of contiguous runs and get most of the benefits of both worlds.',
    mistakes: [
      'Forgetting the index block when you count reads or space.',
      'Assuming that linked files can be read backwards.',
      'Leaving out the pointer when you compute how much data fits in a linked block.',
    ],
    viva: [
      [
        'Which method suits a video that is written once and read in order?',
        'Contiguous, or extents: one seek and then a long transfer.',
      ],
      [
        'What is in an inode?',
        'Type, owner, permissions, size, times, link count and block pointers. Not the name, which is in the directory.',
      ],
      [
        'How does FAT avoid the slow direct access of linked files?',
        'All links are in one table that is cached in memory, so only the final block is read from disk.',
      ],
      [
        'What limits the size of an indexed file?',
        'The number of pointers in the index. Linked index blocks or several levels extend it.',
      ],
      [
        'What is the difference between a hard link and a symbolic link?',
        'A hard link is another directory entry for the same inode. A symbolic link is a small file that contains a path and can dangle.',
      ],
    ],
    exercise:
      'With 1 KB blocks, 4-byte pointers and an inode with 10 direct and one single indirect pointer, what is the largest file? Check your method in Exam Mode, File allocation.',
    code: {
      lang: 'python',
      text: `def reads_to_reach(i, method):
    """Disk reads needed for logical block i, with nothing cached."""
    return {"contiguous": 1, "linked": i + 1, "indexed": 2}[method]


def max_inode_size(block, pointer, direct, single=1, double=0):
    per_block = block // pointer
    return (direct + single * per_block + double * per_block**2) * block


for m in ("contiguous", "linked", "indexed"):
    print(m, reads_to_reach(8, m))
print(max_inode_size(1024, 4, 10) // 1024, "KB")  # 266 KB
`,
    },
  },
];
