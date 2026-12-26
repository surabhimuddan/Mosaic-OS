import type { Command, SpawnSpec } from '../../kernel/core/Commands';
import type { SystemConfig } from '../../kernel/core/SystemConfig';
import type { Instr } from '../../kernel/core/types';
import { deadlockPair } from '../../kernel/shell/Shell';

export interface Scenario {
  id: string;
  title: string;
  summary: string;
  watch: string[];
  config: Partial<SystemConfig>;
  setup: Command[];
}

const C = (ms: number): Instr => ({ op: 'COMPUTE', ms });
const spawn = (spec: SpawnSpec): Command => ({ type: 'spawn', spec });
const inc = (name: string): Instr[] => [
  { op: 'READ_SHARED', name, reg: 'r' },
  { op: 'ADD', reg: 'r', value: 1 },
  { op: 'WRITE_SHARED', name, reg: 'r' },
];
const times = (n: number, f: (i: number) => Instr[]): Instr[] =>
  Array.from({ length: n }, (_, i) => f(i)).flat();

export const SCENARIOS: Scenario[] = [
  {
    id: 'states',
    title: 'Life of a process',
    summary:
      'Three processes compute, wait for I/O and exit. Every state transition is visible.',
    watch: [
      'NEW → READY at arrival',
      'RUNNING → WAITING when I/O starts',
      'WAITING → READY (never straight to RUNNING) when it ends',
    ],
    config: { scheduler: 'fcfs', contextSwitchCost: 1 },
    setup: [
      spawn({ name: 'editor', program: [C(3), { op: 'IO', ms: 6 }, C(2)] }),
      spawn({
        name: 'player',
        arrival: 1,
        program: [C(4), { op: 'IO', ms: 4 }, C(3)],
      }),
      spawn({ name: 'backup', arrival: 2, program: [C(6)] }),
    ],
  },
  {
    id: 'fork-tree',
    title: 'fork() three times',
    summary:
      'A program that calls fork() three times in a row becomes eight processes.',
    watch: [
      'Parent and child both continue after the call',
      'The return value is 0 in the child, the child’s PID in the parent',
      'The tree doubles with every fork',
    ],
    config: { scheduler: 'rr', quantum: 2 },
    setup: [
      spawn({
        name: 'main',
        program: [
          C(1),
          { op: 'FORK' },
          C(1),
          { op: 'FORK' },
          C(1),
          { op: 'FORK' },
          C(2),
        ],
      }),
    ],
  },
  {
    id: 'parent-child',
    title: 'Zombie and wait()',
    summary:
      'A parent starts two children. One finishes while the parent is busy and stays a zombie until wait().',
    watch: [
      'A terminated child keeps its table entry until it is reaped',
      'The second wait() really blocks',
      'wait() with no children returns −1',
    ],
    config: { scheduler: 'rr', quantum: 3 },
    setup: [
      spawn({
        name: 'shell',
        program: [
          { op: 'FORK', name: 'quick', child: [C(2)] },
          {
            op: 'FORK',
            name: 'slow',
            child: [C(3), { op: 'IO', ms: 12 }, C(2)],
          },
          C(9),
          { op: 'WAIT_CHILD' },
          { op: 'WAIT_CHILD' },
          { op: 'WAIT_CHILD' },
          C(1),
        ],
      }),
    ],
  },
  {
    id: 'message-passing',
    title: 'Message passing',
    summary:
      'A sender transfers four values through a bounded channel to a slower receiver.',
    watch: [
      'The sender blocks when the channel is full',
      'Every message costs two system calls: send and receive',
      'Messages arrive in the order they were sent',
    ],
    config: { scheduler: 'rr', quantum: 4, syscallCost: 1 },
    setup: [
      { type: 'channel', name: 'pipe', capacity: 2 },
      spawn({
        name: 'sender',
        program: times(4, (i) => [
          C(1),
          { op: 'SEND', channel: 'pipe', data: `item ${i + 1}` },
        ]),
      }),
      spawn({
        name: 'receiver',
        program: times(4, () => [{ op: 'RECV', channel: 'pipe' }, C(4)]),
      }),
    ],
  },
  {
    id: 'shared-memory',
    title: 'Shared memory with a semaphore pair',
    summary:
      'The same four transfers through a shared variable. Data moves without system calls, but synchronisation is now your job.',
    watch: [
      'Reads and writes do not enter the kernel',
      'The semaphores do',
      'It takes twice as many system calls as message passing: for tiny messages the semaphores cost more than the copy saves',
    ],
    config: { scheduler: 'rr', quantum: 4, syscallCost: 1 },
    setup: [
      { type: 'semaphore', name: 'empty', value: 1 },
      { type: 'semaphore', name: 'full', value: 0 },
      spawn({
        name: 'writer',
        program: times(4, () => [
          C(1),
          { op: 'WAIT', name: 'empty' },
          ...inc('mailbox'),
          { op: 'SIGNAL', name: 'full' },
        ]),
      }),
      spawn({
        name: 'reader',
        program: times(4, () => [
          { op: 'WAIT', name: 'full' },
          { op: 'READ_SHARED', name: 'mailbox', reg: 'x' },
          { op: 'SIGNAL', name: 'empty' },
          C(4),
        ]),
      }),
    ],
  },
  {
    id: 'nonblocking',
    title: 'Non-blocking send',
    summary:
      'The same fast sender, but send() returns at once when the channel is full. Some messages are dropped.',
    watch: [
      'The sender never blocks and finishes early',
      'send() returns 0 when the message was refused',
      'The receiver ends up waiting for messages that never come',
    ],
    config: { scheduler: 'rr', quantum: 4, syscallCost: 1 },
    setup: [
      { type: 'channel', name: 'pipe', capacity: 2 },
      spawn({
        name: 'sender',
        program: times(6, (i) => [
          {
            op: 'SEND',
            channel: 'pipe',
            data: `item ${i + 1}`,
            nonblocking: true,
          },
        ]),
      }),
      spawn({
        name: 'receiver',
        program: [
          C(12),
          ...times(3, () => [{ op: 'RECV', channel: 'pipe' }, C(2)] as Instr[]),
        ],
      }),
    ],
  },
  {
    id: 'threads-race',
    title: 'Threads racing on a counter',
    summary:
      'One process with two threads. Both add to the same variable five times without a lock.',
    watch: [
      'The threads share memory: one variable, two readers',
      'Each thread has its own program counter and registers',
      'The final value is below 10',
    ],
    config: { scheduler: 'rr', quantum: 1 },
    setup: [
      { type: 'shared', name: 'counter', value: 0 },
      spawn({
        name: 'worker',
        pages: 2,
        program: times(5, () => inc('counter')),
        threads: [times(5, () => inc('counter'))],
      }),
    ],
  },
  {
    id: 'threads-mutex',
    title: 'Threads with a mutex',
    summary: 'The same two threads, now locking around read-add-write.',
    watch: [
      'Blocked threads leave the CPU',
      'Ownership is handed over on release',
      'The final value is exactly 10',
    ],
    config: { scheduler: 'rr', quantum: 1 },
    setup: (() => {
      const body = times(5, () => [
        { op: 'ACQUIRE', name: 'm' },
        ...inc('counter'),
        { op: 'RELEASE', name: 'm' },
      ]);
      return [
        { type: 'shared', name: 'counter', value: 0 },
        spawn({ name: 'worker', pages: 2, program: body, threads: [body] }),
      ];
    })(),
  },
  {
    id: 'threads-vs-processes',
    title: 'Threads versus processes',
    summary:
      'Two threads of one process next to a separate process, all touching memory.',
    watch: [
      'The TLB survives a switch between threads of the same process',
      'It is flushed on a switch to another process',
      'The threads fault once per shared page, the process has its own pages',
    ],
    config: {
      scheduler: 'rr',
      quantum: 3,
      frames: 16,
      tlbEntries: 4,
      contextSwitchCost: 1,
    },
    setup: (() => {
      const body = times(6, (i) => [{ op: 'MEM', addr: (i % 2) * 1024 }, C(2)]);
      return [
        spawn({ name: 'threaded', pages: 2, program: body, threads: [body] }),
        spawn({ name: 'separate', pages: 2, program: body }),
      ];
    })(),
  },
  {
    id: 'demand-paging',
    title: 'Demand paging under pressure',
    summary:
      'Two processes need eight pages between them, but only five frames exist.',
    watch: [
      'A fault blocks the process and starts a disk read',
      'The other process runs meanwhile',
      'Dirty victims cost an extra write',
      'The faulting instruction is retried',
    ],
    config: {
      scheduler: 'rr',
      quantum: 5,
      frames: 5,
      tlbEntries: 4,
      replacement: 'lru',
    },
    setup: ['alpha', 'beta'].map((name, k) =>
      spawn({
        name,
        pages: 4,
        program: times(9, (i) => [
          {
            op: 'MEM',
            addr: ((i * (k + 1)) % 4) * 1024 + i,
            write: i % 3 === 0,
          },
          C(2),
        ]),
      }),
    ),
  },
  {
    id: 'thrashing',
    title: 'Thrashing',
    summary:
      'Five processes with working sets of three pages each share six frames.',
    watch: [
      'Almost every reference faults',
      'CPU utilisation collapses while the disk is saturated',
      'Terminating or suspending a process helps more than a faster CPU',
    ],
    config: { scheduler: 'rr', quantum: 4, frames: 6, tlbEntries: 4 },
    setup: Array.from({ length: 5 }, (_, k) =>
      spawn({
        name: `job${k + 1}`,
        pages: 3,
        program: times(10, (i) => [
          { op: 'MEM', addr: (i % 3) * 1024, write: true },
          C(1),
        ]),
      }),
    ),
  },
  {
    id: 'deadlock',
    title: 'Two locks, opposite order',
    summary:
      'alice takes the printer lock then wants the scanner; bob does the reverse.',
    watch: [
      'Each holds one lock while waiting for the other',
      'The wait-for graph closes into a cycle',
      'The CPU goes idle although neither has finished',
    ],
    config: { scheduler: 'rr', quantum: 4 },
    setup: deadlockPair().map(spawn),
  },
  {
    id: 'file-save',
    title: 'Saving a file',
    summary: 'Open, write and close, from system call to disk interrupt.',
    watch: [
      'Three system calls: open, write, close',
      'Blocks allocated by the file system',
      'The process sleeps until the last block is written',
    ],
    config: {
      scheduler: 'rr',
      quantum: 4,
      syscallCost: 1,
      fileAllocation: 'indexed',
    },
    setup: [
      spawn({
        name: 'editor',
        program: [
          C(2),
          { op: 'OPEN', path: '/essay.txt', create: true },
          {
            op: 'WRITE',
            content:
              'Operating systems turn hardware into something usable. '.repeat(
                12,
              ),
          },
          { op: 'CLOSE' },
          C(1),
        ],
      }),
      spawn({ name: 'music', program: [C(20)] }),
    ],
  },
  {
    id: 'printer',
    title: 'Printer spooling',
    summary:
      'Three processes print at once on a device that serves one job at a time.',
    watch: [
      'Jobs queue in FIFO order',
      'Waiting for the printer is blocked time, not ready time',
      'Compare with the contention-free I/O device',
    ],
    config: { scheduler: 'fcfs' },
    setup: ['report', 'photo', 'ticket'].map((name, i) =>
      spawn({
        name,
        program: [C(2), { op: 'IO', ms: 10 - i * 3, device: 'printer' }, C(1)],
      }),
    ),
  },
];

export const scenarioById = (id: string): Scenario => {
  const s = SCENARIOS.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown scenario ${id}`);
  return s;
};
