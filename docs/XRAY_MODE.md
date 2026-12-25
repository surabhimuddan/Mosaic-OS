# X-Ray Mode

**Alt+X**, or the X-Ray button in the taskbar, lifts the desktop and shows the machine room beneath it. The windows keep working.

| | |
| --- | --- |
| Interface | `src/features/xray/XRay.tsx` |
| Choosing the events | `src/features/xray/story.ts` |
| Explanations | `src/kernel/debugging/Explain.ts` |
| Tests | `tests/unit/story.test.ts`, `tests/integration/kernel.test.ts` (explanations), `tests/ui/desktop.test.tsx`, `tests/e2e/journey.spec.ts` |

## What you see

- **The desktop**, lifted and smaller, with a cable from the selected window to its process.
- **CPU:** the running thread, its current instruction, user or kernel mode, and CPU time left in its burst.
- **Ready queue and waiting threads,** in the order the *current policy* would serve them, with the reason each one waits.
- **Memory:** every frame with its owner.
- **Disk and locks:** head position, requests waiting, file blocks in use, every held lock and who waits for it.
- **On the side:** the selected process and what the kernel did for it since your last action.

## Where the events come from

Nothing is staged. A window belongs to a simulated process. Clicking a calculator key sends an `input` command; the kernel delivers it as a keyboard interrupt, wakes the process, schedules it, translates its memory references. Each step is a log entry, and `storyFor` picks those of the selected process from its last keyboard interrupt (or its creation) onwards. It hides a few noisy event types; the Kernel Inspector shows all of them.

```mermaid
flowchart LR
  U[click] --> CMD[input command] --> INT[keyboard interrupt] --> RDY[READY] --> DSP[dispatched]
  DSP --> PF{page fault?} -->|yes| DSK[disk read] --> RDY
  PF -->|no| RUN[compute] --> WT[WAITING for input]
```

## "Why?"

Click any event to see *what happened*, *why*, *which data was compared* and *what it means*. `explain` builds that text only from values the kernel attached at the moment of the decision. For a dispatch these are the eligible threads with the number the policy compared; for an eviction, the candidate frames with their timestamps. The text cannot contradict the engine, because it has no other source.

## Things to try

1. Open the Text Editor with X-Ray on. Watch the start-up page faults, then type and save.
2. Slow the clock down in the taskbar, or pause with Alt+P and step with Alt+S.
3. In the terminal type `frames 10`, then switch between windows. Apps that were quick now fault again.
4. Type `scheduler priority` and watch how the ready queue is reordered.

## What is and is not real

| Real | Simulated |
| --- | --- |
| The window, its pixels and its text | The process, its PID and memory |
| Your click | The CPU time charged for it |
| The file contents you typed | The disk blocks they occupy |

The interface never waits for the simulated machine. A calculation appears at once even when the simulated CPU is busy, because a simulated scheduler that froze your real window would only be annoying. Animation is decorative: with reduced motion everything is shown without it.
