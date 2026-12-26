import { plural } from '../core/text';
import type { LogEvent, LogType } from '../core/EventTypes';
import type { SystemConfig } from '../core/SystemConfig';

export interface Explanation {
  question: string;
  observed: string;
  algorithm: string;
  state: { label: string; value: string }[];
  calculation?: string;
  reason: string;
  consequence: string;
  experiment: string;
}

interface CandidateData {
  tid: number;
  name: string;
  detail: string;
  remaining: number;
  waited: number;
}

export const EXPLAINABLE: ReadonlySet<LogType> = new Set<LogType>([
  'PROCESS_DISPATCHED',
  'PROCESS_PREEMPTED',
  'PROCESS_BLOCKED',
  'PROCESS_READY',
  'PROCESS_TERMINATED',
  'TIME_QUANTUM_EXPIRED',
  'CPU_IDLE',
  'CONTEXT_SWITCH_STARTED',
  'PAGE_FAULT',
  'PAGE_EVICTED',
  'PAGE_WRITEBACK',
  'PAGE_LOADED',
  'TLB_MISS',
  'IO_STARTED',
  'DEADLOCK_DETECTED',
  'DEADLOCK_RESOLVED',
  'LOCK_ACQUIRED',
  'SYSTEM_CALL',
  'QUEUE_LEVEL_CHANGED',
  'SEGMENTATION_FAULT',
]);

const WAIT_ADVICE: Record<string, string> = {
  io: 'Replace the I/O burst with an equal CPU burst and compare turnaround times.',
  disk: 'Change the disk algorithm in Settings and watch how long the same request queues.',
  'page-fault':
    'Give the machine more frames (terminal: frames 64) and count faults again.',
  'free-frame':
    'Every frame is pinned: lower the number of processes or add frames.',
  mutex:
    'Open the Sync Lab and shorten the critical section to see contention fall.',
  semaphore:
    'Raise the semaphore’s initial value in the Sync Lab and see who still blocks.',
  input:
    'This is normal for an interactive app. Click or type in its window to wake it.',
  child: 'Run Lab 02 and move wait() earlier or later in the parent.',
  sleep:
    'Sleeping costs no CPU time. Compare with a busy loop of the same length.',
  printer:
    'Send several print jobs at once and watch them queue behind one another.',
  send: 'Increase the channel capacity in the IPC lab and the sender stops blocking.',
  receive: 'Make the sender start earlier in the IPC lab.',
};

// only uses the data the kernel attached to the event
export function explain(e: LogEvent, config: SystemConfig): Explanation {
  const d = (e.data ?? {}) as Record<string, never>;
  const base = { observed: `t = ${e.time} ms: ${e.message}` };
  switch (e.type) {
    case 'PROCESS_DISPATCHED': {
      const chosen = d.chosen as CandidateData;
      const eligible = d.eligible as CandidateData[];
      const rest = eligible.filter((c) => c.tid !== chosen.tid);
      return {
        ...base,
        question: `Why was ${chosen.name} selected?`,
        algorithm: `${d.policy}. It compares ${d.criterion}.`,
        state: eligible.map((c) => ({
          label: c.name + (c.tid === chosen.tid ? ' (selected)' : ''),
          value: c.detail,
        })),
        calculation: rest.length
          ? `${chosen.detail}  versus  ${rest.map((c) => `${c.name}: ${c.detail}`).join('; ')}`
          : undefined,
        reason: rest.length
          ? `Among ${eligible.length} eligible threads, ${chosen.name} ranks first on ${d.criterion} (${chosen.detail}). Ties go to ${['fcfs', 'rr', 'mlq', 'mlfq'].includes(d.policyId) ? 'whoever entered the queue first' : 'the earlier arrival'}.`
          : `${chosen.name} was the only eligible thread, so any policy would have selected it.`,
        consequence:
          (d.contextSwitch
            ? `The CPU last ran a different thread, so this is a context switch (${config.contextSwitchCost} ms).`
            : 'No context switch was needed.') +
          (d.quantum
            ? ` It may run for ${d.quantum} ms before the timer interrupts.`
            : ' It runs until it blocks, exits or is preempted by the policy.'),
        experiment: rest.length
          ? 'Load this workload in Algorithm Battle and see which policies would have chosen someone else.'
          : 'Spawn two more processes and look at the next decision.',
      };
    }
    case 'PROCESS_PREEMPTED':
      return d.cause === 'quantum'
        ? {
            ...base,
            question: 'Why was this process preempted?',
            algorithm: `${d.policy} with a time quantum of ${d.quantum} ms`,
            state: [
              { label: 'Burst still needed', value: `${d.remaining} ms` },
              { label: 'Others waiting', value: String(d.queueLength) },
            ],
            reason: `It used its whole ${d.quantum} ms slice, still needed ${d.remaining} ms, and other threads were ready.`,
            consequence:
              'It goes to the back of the ready queue, behind anything that arrived at this same instant.',
            experiment:
              'Double the quantum: context switches fall, response time rises.',
          }
        : {
            ...base,
            question: 'Why was this process preempted?',
            algorithm: `${d.policy}. It compares ${d.criterion}.`,
            state: [
              { label: 'Was running', value: String(d.running) },
              { label: `Newly ready: ${d.by}`, value: String(d.ready) },
            ],
            calculation: `${d.ready}  beats  ${d.running}`,
            reason: `${d.by} became ready and ranks strictly better on ${d.criterion}. A tie would not have preempted.`,
            consequence:
              'The preempted process returns to the ready queue and its waiting time starts growing again.',
            experiment:
              'Switch to the non-preemptive version of this policy and compare response times.',
          };
    case 'TIME_QUANTUM_EXPIRED':
      return {
        ...base,
        question: 'What happened when the quantum expired?',
        algorithm: `Time slicing, quantum ${d.quantum} ms`,
        state: [
          { label: 'Remaining burst', value: `${d.remaining} ms` },
          { label: 'Ready queue', value: `${plural(d.queueLength, 'thread')}` },
        ],
        reason: d.preempted
          ? 'Another eligible thread was waiting, so the running one had to give way.'
          : 'The timer fired but nobody else was eligible, so switching would only have cost time.',
        consequence: d.preempted
          ? 'A context switch follows.'
          : 'The same thread starts a fresh quantum without a context switch.',
        experiment:
          'Run a single long process under Round Robin: the timer fires, yet the Gantt chart shows one unbroken bar.',
      };
    case 'CPU_IDLE':
      return {
        ...base,
        question: 'Why is the CPU idle?',
        algorithm:
          'Every policy runs something whenever the ready queue is non-empty.',
        state: [{ label: 'Blocked threads', value: String(d.reason) }],
        reason: `There is nothing to run: ${d.reason}.`,
        consequence:
          'Idle time lowers utilisation until an interrupt or an arrival makes a thread ready.',
        experiment:
          'Raise the degree of multiprogramming: spawn a CPU-bound process next to the I/O-bound ones.',
      };
    case 'PROCESS_BLOCKED':
      return {
        ...base,
        question: 'Why is this process blocked?',
        algorithm: 'Blocking system call or page fault',
        state: [
          {
            label: 'Waiting for',
            value:
              String(d.reason) +
              (d.target !== undefined ? ` (${d.target})` : ''),
          },
        ],
        reason: `It cannot continue: ${d.why}. Keeping it on the CPU would waste time that another process can use.`,
        consequence:
          'It leaves the CPU. The time from now until it wakes counts as blocked time, not as waiting time.',
        experiment:
          WAIT_ADVICE[d.reason as string] ?? 'Watch the event that wakes it.',
      };
    case 'PROCESS_READY':
      return {
        ...base,
        question: 'Why is this process ready now?',
        algorithm: 'Ready-queue admission',
        state: [{ label: 'Ready queue length', value: String(d.queueLength) }],
        reason: `It ${d.why === 'arrived' ? 'has just been admitted' : `was made eligible: ${d.why}`}. It has everything it needs except a CPU.`,
        consequence:
          'Its waiting time accumulates until the scheduler selects it.',
        experiment:
          'Click the next PROCESS_DISPATCHED event to see how it was compared with the others.',
      };
    case 'CONTEXT_SWITCH_STARTED':
      return {
        ...base,
        question: 'Why does a context switch take time?',
        algorithm: 'Dispatcher',
        state: [{ label: 'Cost', value: `${d.cost} ms` }],
        reason:
          'The CPU changes to a different thread, so registers and the program counter are saved in one control block and loaded from another.',
        consequence: `${d.cost} ms pass in which no user work is done${config.tlbAsid ? '' : ', and the TLB is flushed because its entries belong to the old address space'}.`,
        experiment:
          'Set the context switch cost to 0, then to 5, and compare CPU utilisation under Round Robin.',
      };
    case 'PAGE_FAULT':
      return {
        ...base,
        question: 'Why did this page fault occur?',
        algorithm: 'Demand paging',
        state: [
          { label: 'Page', value: String(d.page) },
          { label: 'Backing-store slot', value: String(d.slot) },
          { label: 'Free frames', value: String(d.freeFrames) },
        ],
        reason: `The present bit of page ${d.page} is 0: it was never loaded, or it was evicted.`,
        consequence:
          Number(d.freeFrames) > 0
            ? 'A free frame exists, so only one disk read is needed. The instruction is retried afterwards.'
            : 'No frame is free, so the replacement policy must choose a victim first.',
        experiment:
          'Replay the reference string in the Memory Lab with one more frame.',
      };
    case 'PAGE_EVICTED': {
      const cands = (d.candidates ?? []) as {
        frame: number;
        pid: number;
        page: number;
        loadedAt: number;
        lastUsed: number;
        frequency: number;
        referenced: boolean;
      }[];
      const metric = (c: (typeof cands)[number]) =>
        d.policy === 'lru'
          ? `last used at tick ${c.lastUsed}`
          : d.policy === 'lfu'
            ? `${plural(c.frequency, 'reference')}`
            : d.policy === 'clock'
              ? `reference bit ${c.referenced ? 1 : 0}`
              : `loaded at tick ${c.loadedAt}`;
      return {
        ...base,
        question: `Why was page ${d.page} evicted?`,
        algorithm: `${String(d.policy).toUpperCase()} replacement`,
        state: cands.slice(0, 12).map((c) => ({
          label: `Frame ${c.frame}: P${c.pid} page ${c.page}${c.frame === d.frame ? ' (victim)' : ''}`,
          value: metric(c),
        })),
        reason: `Frame ${d.frame} was chosen because ${d.reason}.${d.wantedBy ? ` The frame was needed for page ${d.wantedPage} of ${d.wantedBy}.` : ''}`,
        consequence: d.dirty
          ? 'The page had been modified, so it must be written to disk before the frame can be reused: two disk operations instead of one.'
          : 'The page was clean, so the copy on disk is current and the frame can be reused at once.',
        experiment:
          'Switch the replacement policy in Settings and compare the fault rate in the System Monitor.',
      };
    }
    case 'PAGE_WRITEBACK':
      return {
        ...base,
        question: 'Why must this page be written back?',
        algorithm: 'Dirty bit',
        state: [{ label: 'Slot', value: String(d.slot) }],
        reason:
          'The page was modified in memory, so the copy on disk is stale.',
        consequence: 'The faulting process waits for a write and then a read.',
        experiment:
          'Lower the share of write references in the Memory Lab and watch dirty evictions fall.',
      };
    case 'PAGE_LOADED':
      return {
        ...base,
        question: 'What happens after a page is loaded?',
        algorithm: 'Demand paging',
        state: [{ label: 'Frame', value: String(d.frame) }],
        reason: 'The disk finished, so the page table entry is marked present.',
        consequence:
          'The process becomes ready and will retry the same instruction. The frame is pinned until then.',
        experiment:
          'Step instruction by instruction: the program counter does not move across the fault.',
      };
    case 'TLB_MISS':
      return {
        ...base,
        question: 'Why was this a TLB miss?',
        algorithm: `${config.tlbEntries}-entry TLB, ${config.tlbPolicy.toUpperCase()} replacement`,
        state: [
          {
            label: 'Address-space tags',
            value: config.tlbAsid
              ? 'yes'
              : 'no: flushed on every process switch',
          },
        ],
        reason:
          'The translation is not cached: first use, evicted by newer entries, or flushed by a context switch.',
        consequence: `One extra memory access (${config.memoryNs} ns) reads the page table.`,
        experiment:
          'Turn on address-space tags in Settings and compare the TLB hit rate.',
      };
    case 'IO_STARTED':
      if (e.resource === 'disk')
        return {
          ...base,
          question: 'Why did the disk head move this way?',
          algorithm: `${d.algorithm} disk scheduling`,
          state: [
            { label: 'Head was at', value: String(d.head) },
            {
              label: 'Pending cylinders',
              value: (d.pending as number[]).join(', '),
            },
            { label: 'Chosen', value: String(d.chosen) },
            { label: 'Waited in queue', value: `${d.waited} ms` },
          ],
          calculation: `⌈${d.distance} / ${config.seekCylindersPerMs}⌉ + ${config.diskServiceMs} = ${d.service} ms`,
          reason: `Cylinder ${d.chosen} was chosen because ${d.reason}.`,
          consequence: `The disk is busy for ${d.service} ms, then raises an interrupt.`,
          experiment:
            'Paste the pending cylinders into the Disk Lab and compare all six algorithms.',
        };
      break;
    case 'DEADLOCK_DETECTED': {
      const edges = d.edges as { from: string; to: string; resource: string }[];
      return {
        ...base,
        question: 'Why is this a deadlock?',
        algorithm: 'Cycle detection in the wait-for graph',
        state: edges.map((x) => ({
          label: `${x.from} waits for`,
          value: `${x.resource}, held by ${x.to}`,
        })),
        reason:
          'Each process holds a mutex the next one needs. A mutex has one instance, so this cycle proves that none of them can ever run again.',
        consequence:
          'They stay blocked forever unless the system intervenes. Everybody else keeps running.',
        experiment:
          'Use Recover to terminate a victim, or make both processes take the locks in the same order.',
      };
    }
    case 'DEADLOCK_RESOLVED':
      return {
        ...base,
        question: 'Why was this process the victim?',
        algorithm: 'Recovery by process termination',
        state: [{ label: 'CPU time lost', value: `${d.cpuTime} ms` }],
        reason:
          'It had used the least CPU time of the processes in the cycle, so the least work is thrown away.',
        consequence: 'Its locks are released and the next waiter proceeds.',
        experiment: 'Prevent the deadlock instead: order the lock requests.',
      };
    case 'PROCESS_TERMINATED':
      return {
        ...base,
        question: 'What happens when a process terminates?',
        algorithm: 'Process termination',
        state: [
          { label: 'Turnaround', value: `${d.turnaround} ms` },
          { label: 'CPU time', value: `${d.cpuTime} ms` },
          { label: 'Frames returned', value: String(d.framesReleased) },
        ],
        reason: String(d.reason),
        consequence:
          'Its frames, backing-store slots, locks and files are released, and a waiting parent is woken.',
        experiment:
          'Watch the memory map while you terminate a process from the Task Manager.',
      };
    case 'SYSTEM_CALL':
      return {
        ...base,
        question: 'What did this system call do?',
        algorithm: `Trap: ${d.path}`,
        state: [
          { label: 'Call', value: `${d.call}(${d.args})` },
          { label: 'Returned', value: String(d.ret) },
        ],
        reason: `User code cannot do this directly. The CPU switched to kernel mode, and the kernel did the following: ${d.action}.`,
        consequence:
          d.ret === 'pending'
            ? 'The caller blocks; the call returns when the operation completes.'
            : 'Control returns to user mode straight away.',
        experiment: `Raise the system call cost in Settings (now ${config.syscallCost} ms) and compare utilisation.`,
      };
    case 'QUEUE_LEVEL_CHANGED':
      return {
        ...base,
        question: 'Why did the queue level change?',
        algorithm: 'Multilevel feedback queue',
        state: [{ label: 'New level', value: d.boost ? '0' : String(d.level) }],
        reason: d.boost
          ? 'The periodic boost returns everything to the top level so that long jobs cannot starve.'
          : `It consumed the full ${d.quantum} ms allotment of its level, which marks it as CPU-bound.`,
        consequence: d.boost
          ? 'All threads compete equally again.'
          : 'It now yields to every thread at a higher level, but gets a longer slice when it does run.',
        experiment:
          'Run an interactive and a CPU-bound process together under MLFQ and compare their response times.',
      };
    case 'SEGMENTATION_FAULT':
      return {
        ...base,
        question: 'Why was the process killed?',
        algorithm: 'Address validation',
        state: [
          { label: 'Address', value: String(d.addr) },
          {
            label: 'Legal pages',
            value: Number(d.pages) > 0 ? `0–${Number(d.pages) - 1}` : 'none',
          },
        ],
        calculation: `page = ⌊${d.addr} / ${config.pageSize}⌋ = ${d.page}`,
        reason:
          'The page number lies outside the page table, so this is a protection violation rather than a page fault.',
        consequence:
          'The kernel terminates the process and reclaims everything it held.',
        experiment: 'Allocate more pages before touching the address.',
      };
    case 'LOCK_ACQUIRED':
      return {
        ...base,
        question: 'Why did it get the lock now?',
        algorithm: 'FIFO mutex with hand-off',
        state: [{ label: 'Mutex', value: String(e.resource) }],
        reason: e.message.includes('handed over')
          ? 'The previous owner released the mutex and it was first in the queue.'
          : 'The mutex was free.',
        consequence:
          'Anyone else who asks for it will block until it is released.',
        experiment:
          'Watch LOCK_REQUESTED events between this one and the release.',
      };
  }
  return {
    ...base,
    question: 'What is this event?',
    algorithm: 'Kernel event log',
    state: Object.entries(d)
      .filter(([, v]) => typeof v !== 'object')
      .map(([label, v]) => ({ label, value: String(v) })),
    reason: e.message,
    consequence: 'See the events that follow at the same time stamp.',
    experiment: 'Filter the log by this process to follow its whole life.',
  };
}
