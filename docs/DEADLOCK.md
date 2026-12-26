# Deadlock

- Avoidance: `src/kernel/deadlock/BankersAlgorithm.ts`
- Detection and recovery: `src/kernel/deadlock/Detection.ts`
- Wait-for graph: `src/kernel/deadlock/WaitForGraph.ts`
- Live detection: `SynchronizationManager.findDeadlock` in `src/kernel/synchronization/SynchronizationManager.ts`
- Tests: `tests/algorithms/deadlock-disk-files.test.ts`
- Try it: Deadlock Lab, or `deadlock create`, `deadlock` and `deadlock recover` in the terminal

A group of processes is deadlocked when each one waits for something only another one in the group can release. Two cars meet on a one-lane bridge and neither can reverse.

All four Coffman conditions have to hold: mutual exclusion, hold and wait, no preemption, circular wait.

| Approach | Idea | Price |
| --- | --- | --- |
| Prevention | make one condition impossible | restricts programs |
| Avoidance | grant only what keeps the state safe | needs maximum claims in advance |
| Detection and recovery | let it happen, then break it | lost work |
| Ignoring it | what general-purpose systems mostly do | an occasional restart |

## Banker's algorithm

A bank only lends money if there's still an order in which everyone could get their full credit and pay it back.

The data is Available[m], Allocation[n][m] and Max[n][m], with Need = Max − Allocation.

```text
safe():
    Work = Available; Finish = [false] * n
    while some i has Finish[i] == false and Need[i] <= Work:
        Work += Allocation[i]; Finish[i] = true
    return all(Finish)

request(i, r):
    if r > Need[i]:     error
    if r > Available:   wait
    pretend to grant r
    if safe(): grant    else: undo and wait
```

### Example

Available (3, 3, 2):

| | Allocation | Max | Need |
| --- | --- | --- | --- |
| P0 | 0 1 0 | 7 5 3 | 7 4 3 |
| P1 | 2 0 0 | 3 2 2 | 1 2 2 |
| P2 | 3 0 2 | 9 0 2 | 6 0 0 |
| P3 | 2 1 1 | 2 2 2 | 0 1 1 |
| P4 | 0 0 2 | 4 3 3 | 4 3 1 |

P1 fits in (3, 3, 2) → Work (5, 3, 2). P3 → (7, 4, 3). P0 → (7, 5, 3). P2 → (10, 5, 5). P4 → (10, 5, 7). It's safe, with ⟨P1, P3, P0, P2, P4⟩.

Textbooks often print ⟨P1, P3, P4, P0, P2⟩, which is just as right. This state has **16** safe sequences and Exam Mode accepts all of them.

It's O(m·n²). Greedy works because finishing a process only ever makes Work bigger, so picking any process that fits can't ruin a later choice. Experiment D1 compared it with an exhaustive search on random states and they always agreed.

Mistakes to avoid:

- using Max instead of Need
- adding Need instead of Allocation when a process finishes
- saying unsafe = deadlocked. Unsafe only means a deadlock can't be ruled out any more.

It assumes a fixed set of processes and resources and honest maximum claims. The lab allows up to 12 processes and 8 resource types.

## Detection

If every resource has one instance, a cycle in the wait-for graph is exactly a deadlock. `findWaitCycle` is a DFS, O(V + E).

With several instances a cycle is necessary but not enough. `detectDeadlock` runs the safety loop with the *current requests* instead of the maximum needs. A process that holds nothing counts as finished, because nobody waits for it.

| | Banker's | Detection |
| --- | --- | --- |
| Question | could it go wrong? | has it gone wrong? |
| Uses | Need (future) | Request (present) |

Try it in *Resource graph*: draw a cycle through a resource with two instances and give the second instance to a process that isn't waiting. There's a cycle, but no deadlock.

## Recovery

`recoverByTermination` kills deadlocked processes one by one, fewest resources first, until nothing is deadlocked. The live kernel picks the process in the cycle with the least CPU time, since that loses the least work. Going one at a time means more detection runs but fewer victims.

## In the live machine

When a thread blocks on a mutex, the search starts at that thread, because a new cycle has to contain the new edge. `DEADLOCK_DETECTED` has the cycle and the resource on each edge. Nothing gets killed automatically, that's up to you: `deadlock recover`, or Deadlock Lab → *Live machine*.

```mermaid
flowchart LR
  A((thread A)) -->|waits for| L2[lock 2]
  L2 -->|held by| B((thread B))
  B -->|waits for| L1[lock 1]
  L1 -->|held by| A
```

## Prevention

The *Prevention* tab has four processes in a ring sharing four resources and searches every schedule. The naive version can deadlock after 12 steps (1,879 states). Ordering the resources, taking all or nothing, or letting one fewer in all make it impossible.

## Limits

Live detection only covers mutexes. A semaphore has no owner, so there's no edge to draw, and cycles through semaphores or channels aren't found. There's no rollback to a checkpoint.
