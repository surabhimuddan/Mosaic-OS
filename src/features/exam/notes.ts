import type { TopicId } from './problems';

/** The short theory behind each exam topic: idea, formulas and a method that works by hand. */
export const TOPIC_NOTES: Record<TopicId, { idea: string; formulas: string[]; method: string[] }> = {
  cpu: {
    idea: 'Several processes are ready and one CPU is free. The policy decides who goes next; the averages follow from the Gantt chart.',
    formulas: [
      'turnaround = completion − arrival',
      'waiting = turnaround − CPU burst (− I/O time, if any)',
      'response = first time on the CPU − arrival',
    ],
    method: [
      'Draw a time axis and mark every arrival.',
      'At each decision point list only the processes that have arrived and are not finished.',
      'Apply the policy to that list. For Round Robin, a process that arrives exactly when a quantum ends joins the queue before the preempted one.',
      'Read completion times off the chart and fill in the table.',
    ],
  },
  pages: {
    idea: 'Memory holds only some pages. On a fault with all frames full, one page must leave, and the policy picks which.',
    formulas: ['fault rate = faults / references', 'hit ratio = 1 − fault rate'],
    method: [
      'Make one column per reference and one row per frame.',
      'The first few faults only fill empty frames.',
      'FIFO: evict the page that was loaded first. A hit changes nothing.',
      'LRU: evict the page whose last use is furthest back. A hit refreshes it.',
      'Optimal: evict the page whose next use is furthest ahead, or never.',
    ],
  },
  allocation: {
    idea: 'Processes ask for memory of different sizes and the free memory is split into holes. The strategy picks the hole.',
    formulas: [
      'external fragmentation: enough memory is free, but not in one piece',
      'internal fragmentation = block size − requested size',
    ],
    method: [
      'Write the holes in address order.',
      'For each request, cross out holes that are too small.',
      'First fit takes the first that remains, best fit the smallest, worst fit the largest.',
      'Replace the hole by what is left of it before you take the next request.',
    ],
  },
  translation: {
    idea: 'A virtual address is a page number and an offset. The page table turns the page into a frame; the offset stays.',
    formulas: [
      'page = address div page size',
      'offset = address mod page size',
      'physical = frame × page size + offset',
    ],
    method: [
      'Divide the address by the page size.',
      'Look the quotient up in the page table.',
      'If the entry is not valid, answer page fault.',
      'Otherwise multiply the frame by the page size and add the remainder.',
    ],
  },
  tlb: {
    idea: 'With the page table in memory every access costs two. The TLB remembers recent translations so that most accesses cost only one.',
    formulas: [
      'EAT = h (t + m) + (1 − h) (t + 2m), for a one-level table',
      'for k levels a miss costs t + (k + 1) m',
    ],
    method: [
      'Write down the cost of a hit: TLB plus one memory access.',
      'Write down the cost of a miss: TLB, table walk, then the access itself.',
      'Weight the two by the hit ratio.',
      'Check that the result lies between them.',
    ],
  },
  banker: {
    idea: 'Every process declares its maximum. A state is safe if some order lets all of them finish even if each asks for its maximum.',
    formulas: ['Need = Max − Allocation', 'after P finishes: Work = Work + Allocation of P'],
    method: [
      'Compute the Need matrix.',
      'Find any unfinished process whose Need fits in Work.',
      'Add its Allocation to Work and mark it finished.',
      'Repeat. If all finish the state is safe, and the order you used is a safe sequence. Others may be equally valid.',
    ],
  },
  detection: {
    idea: 'Detection looks at what processes are asking for now, not at what they might ask for. Those that can never be satisfied are deadlocked.',
    formulas: [
      'one instance per type: deadlock ⇔ cycle',
      'several instances: a cycle is necessary but not sufficient',
    ],
    method: [
      'Mark processes that hold nothing as finished.',
      'Find a process whose Request fits in Work, add its Allocation to Work and mark it.',
      'Repeat until nothing changes.',
      'The unmarked processes are deadlocked.',
    ],
  },
  disk: {
    idea: 'On a moving-head disk the seek dominates, so the order of service decides how long everything takes.',
    formulas: ['total movement = sum of |next − current|', 'seek time = movement × time per cylinder'],
    method: [
      'Sort the requests and mark the head.',
      'Note the direction, and whether the algorithm runs to the end of the disk (SCAN, C-SCAN) or turns at the last request (LOOK, C-LOOK).',
      'For a sweep, add up whole stretches instead of single steps.',
      'State whether the return sweep counts. Here it does.',
    ],
  },
  semaphore: {
    idea: 'A semaphore is a counter with a queue. wait takes a permit or sleeps; signal gives one back or wakes a sleeper.',
    formulas: [
      'classical definition: value = initial − waits + signals',
      'a negative value −k means that k processes are waiting',
    ],
    method: [
      'Start from the initial value.',
      'Subtract one for each wait and add one for each signal.',
      'A wait that makes the value negative blocks its caller.',
      'A signal that finds a sleeper wakes exactly one.',
    ],
  },
  fork: {
    idea: 'fork() returns twice: once in the parent and once in the child. Both continue with the next statement.',
    formulas: ['n unconditional forks in a row: 2ⁿ processes', 'new processes = 2ⁿ − 1'],
    method: [
      'Draw a tree and add one node per successful fork.',
      'Keep track of who executes each fork: conditions on the return value exclude the parent or the child.',
      'In a && b the second runs only if the first is non-zero, so only in the parent. In a || b it runs only in the child.',
      'Count the leaves of the execution, then the output lines.',
    ],
  },
  files: {
    idea: 'A file is a list of blocks. How the list is kept decides how fast you can jump into the middle and how large a file can grow.',
    formulas: [
      'pointers per index block = block size / pointer size',
      'maximum size = (direct + p + p² + p³) × block size',
      'linked access to block i: i + 1 reads',
    ],
    method: [
      'Compute how many pointers fit in one block.',
      'Add up what the direct, single, double and triple pointers reach.',
      'Multiply by the block size only at the end.',
      'For access counts, add the index blocks that must be read first.',
    ],
  },
};
