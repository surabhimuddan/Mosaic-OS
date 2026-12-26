import { explore } from '../../kernel/synchronization/ConcurrencyVM';
import {
  diningProblem,
  petersonProblem,
  producerConsumerProblem,
  raceProblem,
} from '../../kernel/synchronization/Problems';
import { analyzeGraph } from '../../kernel/deadlock/Detection';
import { firstWrite } from './facts';
import type { Lab } from './types';

const pc = (variant: 'semaphores' | 'wrong-order' | 'unprotected') =>
  explore(
    producerConsumerProblem({
      producers: 1,
      consumers: 1,
      capacity: 2,
      items: 3,
      variant,
    }),
  );

export const PART2: Lab[] = [
  {
    no: '07',
    title: "Peterson's algorithm",
    aim: 'Show that two flags and a turn variable solve the critical section problem for two processes, and that the order of two assignments matters.',
    prerequisites: ['Lab 06'],
    theory: [
      'Each process raises its flag to say that it wants to enter, then gives the turn to the other one. It waits while the other wants to enter and it is the other’s turn.',
      'If both arrive together, both write turn, but only one value survives. The process that wrote last waits.',
      'The proof assumes that memory operations happen in program order. Modern processors and compilers may reorder them, so a real implementation needs sequentially consistent atomics.',
    ],
    algorithm: [
      'Set flag[i] to true.',
      'Set turn to j.',
      'While flag[j] is true and turn is j, wait.',
      'Critical section.',
      'Set flag[i] to false.',
    ],
    pseudocode: `flag[i] = true
turn = j
while flag[j] and turn == j: pass
critical()
flag[i] = false`,
    tools: [{ type: 'sync', lab: 'peterson' }],
    setup: 'Start with the correct version, then try the two mistakes.',
    steps: [
      'Let both processes raise their flags, then both write turn. Who waits?',
      'Search all interleavings of the correct version.',
      'Choose “turn, then flag” and replay the shortest violation.',
      'Choose “flags without turn” and search. What goes wrong there?',
    ],
    output: [
      {
        text: 'The correct version has no reachable state with both inside, and no deadlock or livelock.',
        holds: () => {
          const e = explore(petersonProblem('correct'));
          return e.complete && !e.violation && !e.deadlock && !e.livelock;
        },
      },
      {
        text: 'With the two assignments swapped, both can enter.',
        holds: () => explore(petersonProblem('swapped')).violation !== null,
      },
      {
        text: 'Without turn, both can raise their flags and then spin forever. That is a livelock, not a deadlock: both keep running.',
        holds: () => {
          const e = explore(petersonProblem('no-turn'));
          return (
            e.livelock?.schedule.length === 2 && !e.deadlock && !e.violation
          );
        },
      },
    ],
    explanation:
      'The flags alone guarantee mutual exclusion but can block both. The turn alone forces strict alternation. Together they give all three properties. Bounded waiting holds because a process that wants in again gives the turn away first.',
    mistakes: [
      'Setting turn to yourself instead of to the other.',
      'Writing turn before the flag.',
      'Using plain variables in C and expecting it to work on a multicore machine.',
    ],
    viva: [
      [
        'Why does the last writer of turn wait?',
        'It wrote the number of the other process, so the condition turn == j holds for it, while the other finds its own number.',
      ],
      [
        'Show that both cannot be inside.',
        'If both were inside, both flags were true, so each must have seen turn equal to its own number. turn has only one value.',
      ],
      [
        'Why does the algorithm fail on real hardware?',
        'A store can sit in a store buffer while a later load runs. Both processes may then read the other flag as false.',
      ],
      [
        'Is it practical?',
        'Rarely. It busy-waits, handles two processes only, and atomic instructions are simpler and faster. Its value is in the reasoning.',
      ],
      [
        'How does it generalise to n processes?',
        'The filter lock uses n − 1 levels, and Lamport’s bakery algorithm uses numbered tickets.',
      ],
    ],
    exercise:
      'Prove bounded waiting: after P0 has set its flag, how often can P1 enter before P0 does?',
    code: {
      lang: 'c',
      text: `#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>

static atomic_int flag[2], turn;       /* sequentially consistent by default */
static long counter = 0;

static void *work(void *arg) {
    int i = *(int *)arg, j = 1 - i;
    for (int k = 0; k < 100000; k++) {
        atomic_store(&flag[i], 1);
        atomic_store(&turn, j);
        while (atomic_load(&flag[j]) && atomic_load(&turn) == j)
            ;
        counter++;                     /* critical section */
        atomic_store(&flag[i], 0);
    }
    return NULL;
}

int main(void) {
    pthread_t t[2];
    int id[2] = { 0, 1 };
    for (int i = 0; i < 2; i++) pthread_create(&t[i], NULL, work, &id[i]);
    for (int i = 0; i < 2; i++) pthread_join(t[i], NULL);
    printf("%ld (expected 200000)\\n", counter);
    return 0;
}`,
    },
  },
  {
    no: '08',
    title: 'Semaphores',
    aim: 'Use wait and signal for mutual exclusion and for ordering, and predict who sleeps.',
    prerequisites: ['Lab 06'],
    theory: [
      'A semaphore is an integer with a waiting queue and two atomic operations. wait takes a permit or puts the caller to sleep. signal wakes one sleeper or returns the permit.',
      'A binary semaphore, starting at 1, protects a critical section. A counting semaphore, starting at n, controls n identical resources. A semaphore that starts at 0 makes one thread wait for another.',
      'Unlike a mutex, a semaphore has no owner: any thread may signal it. That allows signalling between threads, and it allows mistakes.',
    ],
    algorithm: [
      'wait(s): if s > 0, decrement it; otherwise join the queue and sleep.',
      'signal(s): if somebody sleeps, wake the first; otherwise increment s.',
    ],
    pseudocode: `wait(S):                      signal(S):
  if S.value > 0:               if S.queue not empty:
    S.value -= 1                  wake(S.queue.pop())
  else:                         else:
    S.queue.add(self)             S.value += 1
    sleep()`,
    tools: [{ type: 'sync', lab: 'race' }],
    setup:
      'Choose “Binary semaphore” as protection. The semaphore s starts at 1.',
    steps: [
      'Let T1 pass wait(s). What is the value now?',
      'Let T2 try. It sleeps, and its button is disabled.',
      'Finish T1. Its signal wakes T2 directly; the value stays 0.',
      'Search all interleavings.',
    ],
    output: [
      {
        text: 'Every schedule ends with counter = 2.',
        holds: () => {
          const e = explore(raceProblem('semaphore'));
          return (
            e.complete &&
            e.outcomes.length === 1 &&
            e.outcomes[0].outcome === 'counter = 2'
          );
        },
      },
      {
        text: 'When somebody sleeps, signal hands the permit over instead of raising the value.',
      },
    ],
    explanation:
      'Textbooks use two conventions. In the classical one the value may become negative and its size counts the sleepers. MOSAIC keeps the value at 0 and shows the queue. Both admit the same threads; in an exam, use the one that the question states.',
    mistakes: [
      'Swapping wait and signal around a critical section, which lets everybody in.',
      'Forgetting signal on an early return.',
      'Taking two semaphores in different orders in different threads.',
    ],
    viva: [
      [
        'How does a binary semaphore differ from a mutex?',
        'A mutex has an owner and only the owner may unlock it, which enables priority inheritance and error checks. A semaphore can be signalled by anyone.',
      ],
      [
        'Make statement A in T1 run before statement B in T2.',
        'Use a semaphore that starts at 0. T1 runs A then signal(s); T2 runs wait(s) then B.',
      ],
      [
        'Under the classical definition the value is −3. What does that mean?',
        'Three processes are waiting in the queue.',
      ],
      [
        'Must wait and signal be atomic?',
        'Yes. Otherwise two threads could take the same last permit. The kernel protects them with a spinlock or by disabling interrupts briefly.',
      ],
      [
        'What is the initial value for a pool of 5 connections?',
        '5. Each user waits before and signals after using a connection.',
      ],
    ],
    exercise:
      'Three threads print A, B and C. Using only semaphores, make them print ABCABC… and state the initial values.',
    code: {
      lang: 'c',
      text: `#include <pthread.h>
#include <semaphore.h>
#include <stdio.h>

static sem_t first_done;               /* starts at 0: used for ordering */

static void *first(void *u)  { (void)u; puts("A"); sem_post(&first_done); return NULL; }
static void *second(void *u) { (void)u; sem_wait(&first_done); puts("B"); return NULL; }

int main(void) {
    pthread_t a, b;
    sem_init(&first_done, 0, 0);
    pthread_create(&b, NULL, second, NULL);   /* started first, prints second */
    pthread_create(&a, NULL, first, NULL);
    pthread_join(a, NULL);
    pthread_join(b, NULL);
    sem_destroy(&first_done);
    return 0;
}`,
    },
  },
  {
    no: '09',
    title: 'Producer and consumer',
    aim: 'Coordinate producers and consumers over a bounded buffer, and see why the order of two waits matters.',
    prerequisites: ['Lab 08'],
    theory: [
      'Producers put items into a buffer with a fixed number of slots; consumers take them out. Producers must sleep when it is full, consumers when it is empty.',
      'The classic solution has three semaphores: empty counts free slots, full counts items, and mutex protects the buffer.',
      'A monitor with condition variables does the same. A thread that wakes up must check its condition again, because another may have been faster; hence while, not if.',
    ],
    algorithm: [
      'Producer: wait(empty), lock(mutex), put, unlock(mutex), signal(full).',
      'Consumer: wait(full), lock(mutex), take, unlock(mutex), signal(empty).',
    ],
    pseudocode: `empty = N; full = 0; mutex = 1
producer:                 consumer:
  wait(empty)               wait(full)
  wait(mutex)               wait(mutex)
  buffer.put(item)          item = buffer.take()
  signal(mutex)             signal(mutex)
  signal(full)              signal(empty)`,
    tools: [{ type: 'sync', lab: 'producer' }],
    setup: 'One producer, one consumer, two slots, three items.',
    steps: [
      'Run only the producer until it sleeps. What are empty and full?',
      'Let the consumer take one item. Who wakes up?',
      'Choose “Mistake: mutex first” and run only the consumer. Then try the producer.',
      'Choose “None” and run the consumer first.',
    ],
    output: [
      {
        text: 'The correct version never deadlocks and always consumes everything.',
        holds: () => {
          const e = pc('semaphores');
          return (
            e.complete && !e.deadlock && !e.violation && e.outcomes.length === 1
          );
        },
      },
      {
        text: 'With the mutex taken first, a deadlock is reachable in 4 steps.',
        holds: () => pc('wrong-order').deadlock?.schedule.length === 4,
      },
      {
        text: 'Without synchronisation the consumer can read from an empty buffer in its very first step.',
        holds: () => pc('unprotected').violation?.schedule.length === 1,
      },
    ],
    explanation:
      'In the wrong version a consumer locks the mutex and then sleeps because the buffer is empty. The producer needs that mutex to fill the buffer. Rule: never sleep on a condition while you hold the lock that others need to make it true. Condition variables solve this by releasing the lock while waiting.',
    mistakes: [
      'Locking the mutex before waiting on the counting semaphore.',
      'Testing the condition with if instead of while.',
      'Using a single semaphore for both full and empty.',
    ],
    viva: [
      [
        'Why two counting semaphores?',
        'There are two reasons to sleep: no free slot and no item. Each needs its own queue and count.',
      ],
      [
        'Does the order of the two signals matter?',
        'Not for correctness. Signalling after releasing the mutex avoids waking a thread that immediately blocks on the mutex.',
      ],
      [
        'When can the mutex be left out?',
        'With one producer and one consumer on a ring buffer where each updates only its own index, given proper memory ordering.',
      ],
      [
        'Where does this pattern occur?',
        'Pipes, print queues, thread pools, network buffers and logging.',
      ],
      [
        'What are spurious wakeups?',
        'A condition wait may return although nobody signalled. Re-checking the condition in a loop makes them harmless.',
      ],
    ],
    exercise:
      'Use two producers and two consumers. Is one mutex still enough? What would two mutexes, one per end of the buffer, gain?',
    code: {
      lang: 'c',
      text: `#include <pthread.h>
#include <semaphore.h>
#include <stdio.h>

#define N 4
#define ITEMS 20
static int buffer[N], in, out;
static sem_t empty, full;
static pthread_mutex_t mutex = PTHREAD_MUTEX_INITIALIZER;

static void *producer(void *u) {
    (void)u;
    for (int i = 1; i <= ITEMS; i++) {
        sem_wait(&empty);              /* first the counting semaphore ... */
        pthread_mutex_lock(&mutex);    /* ... then the lock */
        buffer[in] = i;
        in = (in + 1) % N;
        pthread_mutex_unlock(&mutex);
        sem_post(&full);
    }
    return NULL;
}

int main(void) {
    pthread_t p;
    long sum = 0;
    sem_init(&empty, 0, N);
    sem_init(&full, 0, 0);
    pthread_create(&p, NULL, producer, NULL);
    for (int i = 0; i < ITEMS; i++) {  /* main is the consumer */
        sem_wait(&full);
        pthread_mutex_lock(&mutex);
        sum += buffer[out];
        out = (out + 1) % N;
        pthread_mutex_unlock(&mutex);
        sem_post(&empty);
    }
    pthread_join(p, NULL);
    printf("sum=%ld expected=%d\\n", sum, ITEMS * (ITEMS + 1) / 2);
    return 0;
}`,
    },
  },
  {
    no: '10',
    title: 'Readers and writers',
    aim: 'Allow many readers or one writer, and see how the policy decides who starves.',
    prerequisites: ['Lab 08'],
    theory: [
      'Reading does not change data, so several readers may work together. A writer needs the data alone.',
      'Under reader preference the first reader locks out writers and the last one lets them in. If new readers keep arriving, the last one never comes.',
      'Under writer preference a waiting writer stops new readers, and readers can starve. A turnstile that everybody passes in turn is fair to both.',
    ],
    algorithm: [
      'Reader entry: lock the count, increment it; the first reader takes the data semaphore.',
      'Reader exit: lock the count, decrement it; the last reader releases the data semaphore.',
      'Writer: take the data semaphore, write, release it.',
      'Fair version: everyone passes a turnstile first, and a writer holds it while it waits.',
    ],
    pseudocode: `reader:                          writer:
  wait(turnstile)                  wait(turnstile)
  signal(turnstile)                wait(data)
  wait(mutex)                      write()
  readers += 1                     signal(turnstile)
  if readers == 1: wait(data)      signal(data)
  signal(mutex)
  read()
  wait(mutex)
  readers -= 1
  if readers == 0: signal(data)
  signal(mutex)`,
    tools: [{ type: 'sync', lab: 'readers' }],
    setup: 'Three readers and one writer, two rounds each, with long reads.',
    steps: [
      'Run round robin under “Readers first” and move the slider to the first WRITE.',
      'Note the step number.',
      'Do the same under “Writers first” and “Fair”.',
      'Watch the group at the door under each policy.',
    ],
    output: [
      {
        text: 'Under round robin the writer first gets in at step 131 with readers first, 86 with writers first and 80 with the fair turnstile.',
        holds: () =>
          firstWrite('readers') === 131 &&
          firstWrite('writers') === 86 &&
          firstWrite('fair') === 80,
      },
      {
        text: 'Several readers are inside together, but never with the writer.',
      },
    ],
    explanation:
      'All three policies are correct in the sense that data is never corrupted. They differ in who waits. Correctness and fairness are separate questions.',
    mistakes: [
      'Changing the reader count without protection.',
      'Letting every reader take the data semaphore, which makes readers exclude each other.',
      'Assuming that a read-write lock is always faster. For short sections its bookkeeping costs more than it saves.',
    ],
    viva: [
      [
        'Why does only the first reader wait for the data semaphore?',
        'It represents the whole group. Once it holds the semaphore, writers are out and further readers may join.',
      ],
      [
        'Who releases it?',
        'The last reader to leave, which need not be the one that took it. That is why a semaphore is used and not a mutex.',
      ],
      [
        'Which policy starves whom?',
        'Reader preference can starve writers, writer preference can starve readers.',
      ],
      [
        'How does the turnstile make it fair?',
        'A waiting writer holds it, so readers that arrive later queue behind the writer.',
      ],
      [
        'What is read-copy-update?',
        'Readers use the old version without locks, a writer publishes a new version and frees the old one when no reader can still see it. The Linux kernel uses it widely.',
      ],
    ],
    exercise:
      'With two writers and one reader, which policy makes the reader wait longest? Predict, then measure.',
    code: {
      lang: 'c',
      text: `#include <pthread.h>
#include <stdio.h>

static pthread_rwlock_t lock = PTHREAD_RWLOCK_INITIALIZER;
static int value = 0;

static void *reader(void *u) {
    (void)u;
    pthread_rwlock_rdlock(&lock);      /* shared with other readers */
    printf("read %d\\n", value);
    pthread_rwlock_unlock(&lock);
    return NULL;
}

static void *writer(void *u) {
    (void)u;
    pthread_rwlock_wrlock(&lock);      /* exclusive */
    value++;
    pthread_rwlock_unlock(&lock);
    return NULL;
}

int main(void) {
    pthread_t t[4];
    pthread_create(&t[0], NULL, writer, NULL);
    for (int i = 1; i < 4; i++) pthread_create(&t[i], NULL, reader, NULL);
    for (int i = 0; i < 4; i++) pthread_join(t[i], NULL);
    return 0;
}`,
    },
  },
  {
    no: '11',
    title: 'Dining philosophers',
    aim: 'Produce a circular wait with five threads and compare three ways to prevent it.',
    prerequisites: ['Lab 08'],
    theory: [
      'Five philosophers sit at a round table with one fork between neighbours. Each needs both neighbouring forks to eat.',
      'If everyone takes the left fork first, everyone may hold one fork and wait for the next. Nobody can ever eat.',
      'It is a model for any program in which threads need several locks.',
    ],
    algorithm: [
      'Ordered: always pick up the lower-numbered fork first.',
      'Waiter: ask permission, take both forks, then let the next one ask.',
      'One seat fewer: at most n − 1 philosophers may reach for forks.',
    ],
    pseudocode: `philosopher(i):
  loop:
    think()
    a, b = sorted(i, (i + 1) mod n)
    lock(fork[a]); lock(fork[b])
    eat()
    unlock(fork[a]); unlock(fork[b])`,
    tools: [{ type: 'sync', lab: 'dining' }],
    setup: 'Five philosophers with the naive strategy.',
    steps: [
      'Run each philosopher until it holds its left fork.',
      'Try to continue. Every one waits for its neighbour.',
      'Choose another strategy and try to build the same situation.',
      'Search all interleavings with four philosophers for each strategy.',
    ],
    output: [
      {
        text: 'With the naive strategy the shortest path into deadlock has 15 steps: think, left fork and a failed right fork for each of the five.',
        holds: () =>
          explore(diningProblem(5, 1, 'naive')).deadlock?.schedule.length ===
          15,
      },
      {
        text: 'With four philosophers, none of the three other strategies can deadlock.',
        holds: () =>
          (['ordered', 'waiter', 'limited'] as const).every((x) => {
            const e = explore(diningProblem(4, 1, x));
            return e.complete && !e.deadlock && !e.violation;
          }),
      },
    ],
    explanation:
      'Each strategy breaks one deadlock condition. An order on the forks breaks circular wait. The waiter makes taking both forks one step and so breaks hold and wait. An empty seat guarantees that at least one philosopher finds both forks.',
    mistakes: [
      'Letting everyone put the fork down and retry at the same moment. They may repeat this forever: a livelock.',
      'Assuming that no deadlock means no starvation.',
      'Making only the odd ones reverse their order and not being able to say why that also works.',
    ],
    viva: [
      [
        'How many of five philosophers can eat at the same time?',
        'At most two, because each needs two of the five forks.',
      ],
      [
        'Which condition does lock ordering remove?',
        'Circular wait. Along a cycle the numbers would have to increase forever.',
      ],
      [
        'Why does a limit of n − 1 work?',
        'With n forks and n − 1 philosophers, at least one philosopher finds both forks free or soon released.',
      ],
      [
        'Can a philosopher starve under lock ordering?',
        'With unfair locks, yes. With first-come queues on each fork, the wait is bounded.',
      ],
      [
        'Where does this occur in practice?',
        'Transferring money between two accounts, each with its own lock. Banks lock the lower account number first.',
      ],
    ],
    exercise:
      'Show that it is enough if a single philosopher takes the right fork first.',
    code: {
      lang: 'c',
      text: `#include <pthread.h>
#include <stdio.h>

#define N 5
static pthread_mutex_t fork_[N];

static void *philosopher(void *arg) {
    int i = *(int *)arg;
    int a = i, b = (i + 1) % N;
    if (a > b) { int t = a; a = b; b = t; }   /* global order: no cycle */
    for (int meal = 0; meal < 1000; meal++) {
        pthread_mutex_lock(&fork_[a]);
        pthread_mutex_lock(&fork_[b]);
        /* eat */
        pthread_mutex_unlock(&fork_[b]);
        pthread_mutex_unlock(&fork_[a]);
    }
    return NULL;
}

int main(void) {
    pthread_t t[N];
    int id[N];
    for (int i = 0; i < N; i++) pthread_mutex_init(&fork_[i], NULL);
    for (int i = 0; i < N; i++) { id[i] = i; pthread_create(&t[i], NULL, philosopher, &id[i]); }
    for (int i = 0; i < N; i++) pthread_join(t[i], NULL);
    puts("everyone ate 1000 times");
    return 0;
}`,
    },
  },
  {
    no: '12',
    title: 'Deadlock detection',
    aim: 'Read a resource allocation graph, run the detection algorithm and tell a cycle from a deadlock.',
    prerequisites: ['Lab 11', 'Matrices'],
    theory: [
      'In a resource allocation graph an arrow from a process to a resource is a request, and an arrow from an instance to a process is an assignment.',
      'With one instance per resource, a cycle is a deadlock. With several instances, a cycle is necessary but not sufficient: a holder outside the cycle may release an instance.',
      'The detection algorithm assumes that every process whose request can be met finishes and returns what it holds. Those that remain are deadlocked.',
    ],
    algorithm: [
      'Work = Available. Mark every process that holds nothing.',
      'Find an unmarked process whose Request fits in Work.',
      'Add its Allocation to Work and mark it. Repeat.',
      'The unmarked processes are deadlocked.',
    ],
    pseudocode: `work = available
finish[i] = (allocation[i] == 0)
while exists i: not finish[i] and request[i] <= work:
    work += allocation[i]
    finish[i] = true
deadlocked = { i : not finish[i] }`,
    tools: [{ type: 'deadlock', tab: 'graph' }],
    setup: 'Load “Cycle with deadlock”, then “Cycle without deadlock”.',
    steps: [
      'Trace the highlighted cycle.',
      'Step through the detection algorithm in both examples.',
      'In the second, find the process that breaks the cycle.',
      'Recover the first by terminating a victim.',
    ],
    output: [
      {
        text: 'The first example is a deadlock of P0, P1 and P2.',
        holds: () =>
          analyzeGraph({
            processes: 3,
            instances: [1, 1, 1],
            edges: [
              { kind: 'assignment', process: 0, resource: 0 },
              { kind: 'request', process: 0, resource: 1 },
              { kind: 'assignment', process: 1, resource: 1 },
              { kind: 'request', process: 1, resource: 2 },
              { kind: 'assignment', process: 2, resource: 2 },
              { kind: 'request', process: 2, resource: 0 },
            ],
          }).deadlocked.length === 3,
      },
      {
        text: 'The second has a cycle but no deadlock, because P1 and P3 can finish.',
        holds: () => {
          const a = analyzeGraph({
            processes: 4,
            instances: [2, 2],
            edges: [
              { kind: 'assignment', process: 0, resource: 1 },
              { kind: 'request', process: 0, resource: 0 },
              { kind: 'assignment', process: 1, resource: 0 },
              { kind: 'assignment', process: 2, resource: 0 },
              { kind: 'request', process: 2, resource: 1 },
              { kind: 'assignment', process: 3, resource: 1 },
            ],
          });
          return a.cycle !== null && a.deadlocked.length === 0;
        },
      },
    ],
    explanation:
      'Detection looks at present requests, not at declared maxima. It can run rarely, when utilisation drops for instance, but then the system must recover: end a process, or take a resource away and roll its owner back.',
    mistakes: [
      'Calling every cycle a deadlock.',
      'Using Max or Need instead of the current Request.',
      'Forgetting that recovery can pick the same victim again and again, which starves it.',
    ],
    viva: [
      [
        'When is a cycle sufficient for deadlock?',
        'When every resource type in it has a single instance.',
      ],
      [
        'How often should detection run?',
        'It depends on how often deadlocks occur and how many processes they affect. Common choices are at fixed intervals or when CPU utilisation falls.',
      ],
      [
        'How is a victim chosen?',
        'By cost: priority, work lost, resources held, resources still needed, and how often it was chosen before.',
      ],
      [
        'What do most general-purpose systems do about deadlock?',
        'They ignore it for user programs, the “ostrich algorithm”, because it is rare there and prevention is costly.',
      ],
      [
        'What is a wait-for graph?',
        'The resource graph with the resources removed: P points to Q if P waits for something that Q holds. It is valid for single-instance resources.',
      ],
    ],
    exercise:
      'Draw a graph with two resources of two instances each in which three processes are deadlocked. Check it in the editor.',
    code: {
      lang: 'python',
      text: `def detect(available, allocation, request):
    work = available[:]
    finish = [not any(row) for row in allocation]
    progress = True
    while progress:
        progress = False
        for i, done in enumerate(finish):
            if not done and all(r <= w for r, w in zip(request[i], work)):
                work = [w + a for w, a in zip(work, allocation[i])]
                finish[i] = progress = True
    return [i for i, done in enumerate(finish) if not done]


allocation = [[1, 0], [0, 1]]
request = [[0, 1], [1, 0]]
print(detect([0, 0], allocation, request))  # [0, 1]: both are deadlocked
`,
    },
  },
];
