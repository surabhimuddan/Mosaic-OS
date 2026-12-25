# Deadlock

| | |
| --- | --- |
| Avoidance | `src/kernel/deadlock/BankersAlgorithm.ts` |
| Detection and recovery | `src/kernel/deadlock/Detection.ts` |
| Wait-for graph | `src/kernel/deadlock/WaitForGraph.ts` |
| Live detection | `SynchronizationManager.findDeadlock` in `src/kernel/synchronization/SynchronizationManager.ts` |
| Tests | `tests/algorithms/deadlock-disk-files.test.ts` |
| Try it | Deadlock Lab; terminal: `deadlock create`, `deadlock`, `deadlock recover` |

## Definition

A set of processes is deadlocked when each waits for something only another member can release. Two cars meet on a single-lane bridge, and neither can reverse.

**Four conditions, all necessary** (Coffman): mutual exclusion, hold and wait, no preemption, circular wait.

| Approach | Idea | Price |
| --- | --- | --- |
| Prevention | make one condition impossible | restricts programs |
| Avoidance | grant only what keeps the state safe | needs maximum claims in advance |
| Detection and recovery | let it happen, then break it | lost work |
| Ignoring it | what general-purpose systems mostly do | an occasional restart |

---

## Banker's algorithm

- **Intuition:** a banker lends only if, even when everyone asks for their full credit, there is an order in which all can be served and pay back.
- **Data:** Available[m], Allocation[n][m], Max[n][m], Need = Max − Allocation.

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

### Worked example

Available (3, 3, 2):

| | Allocation | Max | Need |
| --- | --- | --- | --- |
| P0 | 0 1 0 | 7 5 3 | 7 4 3 |
| P1 | 2 0 0 | 3 2 2 | 1 2 2 |
| P2 | 3 0 2 | 9 0 2 | 6 0 0 |
| P3 | 2 1 1 | 2 2 2 | 0 1 1 |
| P4 | 0 0 2 | 4 3 3 | 4 3 1 |

P1 fits in (3, 3, 2) → Work (5, 3, 2). P3 → (7, 4, 3). P0 → (7, 5, 3). P2 → (10, 5, 5). P4 → (10, 5, 7). Safe, with ⟨P1, P3, P0, P2, P4⟩.

Textbooks often print ⟨P1, P3, P4, P0, P2⟩. That is also right: this state has **16** safe sequences. Exam Mode accepts any of them.

- **Complexity:** O(m·n²) time, O(m·n) space.
- **Why greedy works:** finishing a process only ever increases Work, so taking any process that fits can never spoil a later choice. Experiment D1 compared the greedy answer with an exhaustive search on random states and found no disagreement.
- **Common mistakes:** computing with Max instead of Need; adding Need instead of Allocation; saying *unsafe* means *deadlocked*. Unsafe means deadlock can no longer be ruled out.
- **Limits:** fixed processes and resources, honest maximum claims. The input is limited to 12 processes and 8 resource types.

---

## Detection

**One instance per type:** a cycle in the wait-for graph is exactly a deadlock. `findWaitCycle` is a depth-first search, O(V + E).

**Several instances:** a cycle is necessary but not sufficient. `detectDeadlock` runs the safety loop with *current requests* instead of maximum needs. A process holding nothing counts as finished, because nobody waits for it.

| | Banker's | Detection |
| --- | --- | --- |
| Question | could it go wrong? | has it gone wrong? |
| Uses | Need (future) | Request (present) |

Try it in *Resource graph*: draw a cycle through a resource with two instances and give the second one to a process that waits for nothing. The lab reports the cycle and says there is no deadlock.

## Recovery

`recoverByTermination` ends deadlocked processes one at a time, cheapest first (fewest resources held), until detection finds nothing. The live kernel picks the process in the cycle with the least CPU time, because it loses the least work. Killing one at a time and checking again costs more detection runs, but fewer victims than killing all.

## In the live machine

A thread that blocks on a mutex triggers a search starting from itself, because a new cycle must contain the new edge. The event `DEADLOCK_DETECTED` carries the cycle and the resource on each edge. Nothing is killed automatically: you decide, with `deadlock recover` or Deadlock Lab → *Live machine*.

```mermaid
flowchart LR
  A((thread A)) -->|waits for| L2[lock 2]
  L2 -->|held by| B((thread B))
  B -->|waits for| L1[lock 1]
  L1 -->|held by| A
```

## Prevention in the lab

The *Prevention* tab applies four strategies to four processes in a ring that share four resources, and searches every schedule. The naive version can deadlock after 12 steps (1,879 states searched); ordering the resources, taking all or nothing, and admitting one fewer cannot.

## Assumptions and limits

Live detection covers mutexes. Cycles through semaphores or channels are not detected, because a semaphore has no owner and hence no edge to draw. Rollback to a checkpoint as a recovery strategy is not implemented.
