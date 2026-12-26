import {
  at,
  branch,
  calc,
  csignal,
  cwait,
  jump,
  lock,
  mutualExclusion,
  put,
  read,
  region,
  regionOf,
  signal,
  take,
  unlock,
  wait,
  work,
  write,
  type VmInstr,
  type VmProblem,
} from './ConcurrencyVM';

const repeat = (n: number, f: (i: number) => VmInstr[]): VmInstr[] =>
  Array.from({ length: n }, (_, i) => f(i)).flat();

// counter++ as read, add, write
export function raceProblem(
  protection: 'none' | 'mutex' | 'semaphore',
  increments = 1,
): VmProblem {
  const enter =
    protection === 'mutex'
      ? [lock('m')]
      : protection === 'semaphore'
        ? [wait('s')]
        : [];
  const leave =
    protection === 'mutex'
      ? [unlock('m')]
      : protection === 'semaphore'
        ? [signal('s')]
        : [];
  const program = repeat(increments, () => [
    ...region('entry', enter),
    ...region('critical', [
      read('counter', 'r'),
      calc('r', (x) => x.r + 1, 'r = r + 1'),
      write('counter', (x) => x.r, 'counter = r'),
    ]),
    ...region('exit', leave),
  ]);
  return {
    id: `race-${protection}`,
    threads: [
      { name: 'T1', program },
      { name: 'T2', program },
    ],
    shared: { counter: 0 },
    mutexes: protection === 'mutex' ? ['m'] : [],
    semaphores: protection === 'semaphore' ? { s: 1 } : {},
    invariants: protection === 'none' ? [] : [mutualExclusion],
    outcome: (s) => `counter = ${s.shared.counter}`,
    expected: `counter = ${2 * increments}`,
  };
}

export function criticalSectionProblem(
  protocol: 'none' | 'broken-flag' | 'mutex',
): VmProblem {
  const make = (): VmInstr[] => {
    const cs = region('critical', [
      work('use the shared resource', 'cs'),
      work('still using it', 'cs'),
    ]);
    const rest = region('remainder', [work('remainder section')]);
    if (protocol === 'mutex')
      return [
        ...region('entry', [lock('m')]),
        ...cs,
        ...region('exit', [unlock('m')]),
        ...rest,
      ];
    if (protocol === 'broken-flag')
      // test and set are separate steps, so both threads can pass the test
      return [
        ...region('entry', [
          at('spin', read('busy', 'b', 'b = busy')),
          branch((r) => r.b === 1, 'spin', 'if b: goto spin'),
          write('busy', () => 1, 'busy = 1'),
        ]),
        ...cs,
        ...region('exit', [write('busy', () => 0, 'busy = 0')]),
        ...rest,
      ];
    return [...cs, ...rest];
  };
  return {
    id: `critical-${protocol}`,
    threads: [
      { name: 'P0', program: make() },
      { name: 'P1', program: make() },
    ],
    shared: protocol === 'broken-flag' ? { busy: 0 } : {},
    mutexes: protocol === 'mutex' ? ['m'] : [],
    invariants: [mutualExclusion],
    outcome: () => 'both finished',
    expected: 'both finished',
  };
}

// correct version plus two broken ones
export function petersonProblem(
  variant: 'correct' | 'swapped' | 'no-turn',
): VmProblem {
  const make = (i: 0 | 1): VmInstr[] => {
    const j = 1 - i;
    const setFlag = write(`flag${i}`, () => 1, `flag[${i}] = true`);
    const setTurn = write('turn', () => j, `turn = ${j}`);
    const intent =
      variant === 'correct'
        ? [setFlag, setTurn]
        : variant === 'swapped'
          ? [setTurn, setFlag]
          : [setFlag];
    const spin =
      variant === 'no-turn'
        ? [
            at('spin', read(`flag${j}`, 'f', `f = flag[${j}]`)),
            branch((r) => r.f === 1, 'spin', 'while f: spin'),
          ]
        : [
            at('spin', read(`flag${j}`, 'f', `f = flag[${j}]`)),
            branch((r) => r.f === 0, 'cs', 'if !f: enter'),
            read('turn', 't', 't = turn'),
            branch((r) => r.t === j, 'spin', `if t == ${j}: spin`),
          ];
    return [
      ...region('entry', [...intent, ...spin]),
      ...region('critical', [at('cs', work('critical section', 'cs'))]),
      ...region('exit', [write(`flag${i}`, () => 0, `flag[${i}] = false`)]),
    ];
  };
  return {
    id: `peterson-${variant}`,
    threads: [
      { name: 'P0', program: make(0) },
      { name: 'P1', program: make(1) },
    ],
    shared: {
      flag0: 0,
      flag1: 0,
      ...(variant === 'no-turn' ? {} : { turn: 0 }),
    },
    invariants: [mutualExclusion],
    outcome: () => 'both finished',
    expected: 'both finished',
  };
}

export type BufferVariant =
  'semaphores' | 'monitor' | 'wrong-order' | 'unprotected';

// 'wrong-order' takes the mutex before the semaphore, which can deadlock
export function producerConsumerProblem(o: {
  producers: number;
  consumers: number;
  capacity: number;
  items: number;
  variant: BufferVariant;
}): VmProblem {
  const { producers, consumers, capacity, items, variant } = o;
  if (consumers < 1 || producers < 1 || (producers * items) % consumers !== 0)
    throw new Error('Items must divide evenly among the consumers');
  const each = (producers * items) / consumers;
  const producer = (p: number) =>
    repeat(items, (n) => {
      const v = p * 10 + n + 1;
      const store = put('buffer', () => v, `buffer.put(${v})`);
      if (variant === 'monitor')
        return [
          ...region('entry', [
            lock('monitor'),
            at(`full${n}`, read('count', 'c', 'c = count')),
            branch(
              (r) => r.c < capacity,
              `ok${n}`,
              `if c < ${capacity}: proceed`,
            ),
            cwait('notFull', 'monitor'),
            jump(`full${n}`, 're-check'),
          ]),
          ...region('critical', [
            at(`ok${n}`, store),
            read('count', 'c', 'c = count'),
            write('count', (r) => r.c + 1, 'count = c + 1'),
            csignal('notEmpty'),
          ]),
          ...region('exit', [unlock('monitor')]),
        ];
      const guard =
        variant === 'wrong-order'
          ? [lock('mutex'), wait('empty')]
          : variant === 'unprotected'
            ? []
            : [wait('empty'), lock('mutex')];
      const leave =
        variant === 'unprotected' ? [] : [unlock('mutex'), signal('full')];
      return [
        ...region('remainder', [work(`produce item ${v}`)]),
        ...region('entry', guard),
        ...region('critical', [store]),
        ...region('exit', leave),
      ];
    });
  const consumer = () =>
    repeat(each, (n) => {
      const grab = take('buffer', 'x', 'x = buffer.take()');
      if (variant === 'monitor')
        return [
          ...region('entry', [
            lock('monitor'),
            at(`empty${n}`, read('count', 'c', 'c = count')),
            branch((r) => r.c > 0, `ok${n}`, 'if c > 0: proceed'),
            cwait('notEmpty', 'monitor'),
            jump(`empty${n}`, 're-check'),
          ]),
          ...region('critical', [
            at(`ok${n}`, grab),
            read('count', 'c', 'c = count'),
            write('count', (r) => r.c - 1, 'count = c - 1'),
            csignal('notFull'),
          ]),
          ...region('exit', [unlock('monitor')]),
        ];
      const guard =
        variant === 'wrong-order'
          ? [lock('mutex'), wait('full')]
          : variant === 'unprotected'
            ? []
            : [wait('full'), lock('mutex')];
      const leave =
        variant === 'unprotected' ? [] : [unlock('mutex'), signal('empty')];
      return [
        ...region('entry', guard),
        ...region('critical', [grab]),
        ...region('exit', leave),
        ...region('remainder', [work('consume x')]),
      ];
    });
  const sem = variant === 'semaphores' || variant === 'wrong-order';
  return {
    id: `pc-${variant}`,
    threads: [
      ...Array.from({ length: producers }, (_, p) => ({
        name: `Producer ${p + 1}`,
        program: producer(p),
      })),
      ...Array.from({ length: consumers }, (_, c) => ({
        name: `Consumer ${c + 1}`,
        program: consumer(),
      })),
    ],
    shared: variant === 'monitor' ? { count: 0 } : {},
    mutexes: sem ? ['mutex'] : variant === 'monitor' ? ['monitor'] : [],
    semaphores: sem ? { empty: capacity, full: 0 } : {},
    conditions: variant === 'monitor' ? ['notFull', 'notEmpty'] : [],
    buffers: { buffer: capacity },
    invariants: variant === 'unprotected' ? [] : [mutualExclusion],
    outcome: (s) =>
      `all ${producers * items} items consumed, ${s.buffers.buffer.items.length} left`,
    expected: `all ${producers * items} items consumed, 0 left`,
  };
}

export type RwPolicy = 'readers' | 'writers' | 'fair';

export function readersWritersProblem(o: {
  readers: number;
  writers: number;
  rounds: number;
  policy: RwPolicy;
  accessSteps?: number;
}): VmProblem {
  // long reads overlap, which is what starves the writers
  const { readers, writers, rounds, policy, accessSteps = 2 } = o;
  const access = (first: string, rest: string, tag: string) =>
    Array.from({ length: accessSteps }, (_, i) => work(i ? rest : first, tag));
  const inc = (v: string, d: number) => [
    read(v, 'c', `c = ${v}`),
    calc('c', (r) => r.c + d, `c = c ${d > 0 ? '+' : '-'} 1`),
    write(v, (r) => r.c, `${v} = c`),
  ];
  const reading = region(
    'critical',
    access('READ the data', 'still reading', 'read'),
  );
  const writing = region(
    'critical',
    access('WRITE the data', 'still writing', 'write'),
  );
  const firstIn = (n: string, count: number, s: string) => [
    branch((r) => r.c !== count, n, `if c != ${count}: skip`),
    wait(s),
  ];
  const lastOut = (n: string, s: string) => [
    branch((r) => r.c !== 0, n, 'if c != 0: skip'),
    signal(s),
  ];

  const reader = () =>
    repeat(rounds, (i) => {
      const enter = [
        wait('mutex'),
        ...inc('readers', 1),
        ...firstIn(`in${i}`, 1, 'data'),
        at(`in${i}`, signal('mutex')),
      ];
      const leave = [
        wait('mutex'),
        ...inc('readers', -1),
        ...lastOut(`out${i}`, 'data'),
        at(`out${i}`, signal('mutex')),
      ];
      const gate =
        policy === 'fair'
          ? [wait('turnstile'), signal('turnstile')]
          : policy === 'writers'
            ? [wait('readTry'), ...enter, signal('readTry')]
            : [];
      return [
        ...region('entry', policy === 'writers' ? gate : [...gate, ...enter]),
        ...reading,
        ...region('exit', leave),
      ];
    });
  const writer = () =>
    repeat(rounds, (i) => {
      const prepare = region(
        'remainder',
        access('prepare an update', 'still preparing', 'prepare'),
      );
      if (policy === 'fair')
        return [
          ...prepare,
          ...region('entry', [wait('turnstile'), wait('data')]),
          ...writing,
          ...region('exit', [signal('turnstile'), signal('data')]),
        ];
      if (policy === 'writers')
        return [
          ...prepare,
          ...region('entry', [
            wait('wmutex'),
            ...inc('writers', 1),
            ...firstIn(`win${i}`, 1, 'readTry'),
            at(`win${i}`, signal('wmutex')),
            wait('data'),
          ]),
          ...writing,
          ...region('exit', [
            signal('data'),
            wait('wmutex'),
            ...inc('writers', -1),
            ...lastOut(`wout${i}`, 'readTry'),
            at(`wout${i}`, signal('wmutex')),
          ]),
        ];
      return [
        ...prepare,
        ...region('entry', [wait('data')]),
        ...writing,
        ...region('exit', [signal('data')]),
      ];
    });
  return {
    id: `rw-${policy}`,
    threads: [
      ...Array.from({ length: readers }, (_, i) => ({
        name: `Reader ${i + 1}`,
        program: reader(),
      })),
      ...Array.from({ length: writers }, (_, i) => ({
        name: `Writer ${i + 1}`,
        program: writer(),
      })),
    ],
    shared: policy === 'writers' ? { readers: 0, writers: 0 } : { readers: 0 },
    semaphores: {
      mutex: 1,
      data: 1,
      ...(policy === 'fair' ? { turnstile: 1 } : {}),
      ...(policy === 'writers' ? { readTry: 1, wmutex: 1 } : {}),
    },
    invariants: [
      {
        name: 'A writer is alone',
        check: (s, p) => {
          const inside = p.threads.flatMap((t, i) =>
            regionOf(p, s, i) === 'critical' ? [t.name] : [],
          );
          return inside.length > 1 && inside.some((n) => n.startsWith('Writer'))
            ? `${inside.join(' and ')} access the data together`
            : null;
        },
      },
    ],
    outcome: () => 'all finished',
    expected: 'all finished',
  };
}

export type DiningStrategy = 'naive' | 'ordered' | 'waiter' | 'limited';

export function diningProblem(
  n: number,
  rounds: number,
  strategy: DiningStrategy,
): VmProblem {
  if (n < 2 || n > 7) throw new Error('Between 2 and 7 philosophers');
  const program = (i: number): VmInstr[] =>
    repeat(rounds, () => {
      const left = `fork${i}`;
      const right = `fork${(i + 1) % n}`;
      const [a, b] =
        strategy === 'ordered' && i > (i + 1) % n
          ? [right, left]
          : [left, right];
      const pick = [lock(a), lock(b)];
      const entry =
        strategy === 'waiter'
          ? [lock('waiter'), ...pick, unlock('waiter')]
          : strategy === 'limited'
            ? [wait('room'), ...pick]
            : pick;
      return [
        ...region('remainder', [work('think', 'think')]),
        ...region('entry', entry),
        ...region('critical', [work('eat', 'eat')]),
        ...region('exit', [
          unlock(a),
          unlock(b),
          ...(strategy === 'limited' ? [signal('room')] : []),
        ]),
      ];
    });
  return {
    id: `dining-${strategy}`,
    threads: Array.from({ length: n }, (_, i) => ({
      name: `Philosopher ${i}`,
      program: program(i),
    })),
    shared: {},
    mutexes: [
      ...Array.from({ length: n }, (_, i) => `fork${i}`),
      ...(strategy === 'waiter' ? ['waiter'] : []),
    ],
    semaphores: strategy === 'limited' ? { room: n - 1 } : {},
    invariants: [
      {
        name: 'Neighbours never eat together',
        check: (s, p) => {
          const eats = (i: number) => regionOf(p, s, i) === 'critical';
          for (let i = 0; i < n; i++)
            if (n > 1 && eats(i) && eats((i + 1) % n))
              return `Philosophers ${i} and ${(i + 1) % n} eat with the same fork`;
          return null;
        },
      },
    ],
    outcome: () => 'everyone ate',
    expected: 'everyone ate',
  };
}
