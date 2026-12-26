# X-Ray mode

Press **Alt+X** (or the X-Ray button in the taskbar) and the desktop lifts up so you can see the machine under it. The windows still work.

- UI: `src/features/xray/XRay.tsx`
- Which events are shown: `src/features/xray/story.ts`
- The explanations: `src/kernel/debugging/Explain.ts`
- Tests: `tests/unit/story.test.ts`, `tests/integration/kernel.test.ts`, `tests/ui/desktop.test.tsx`, `tests/e2e/journey.spec.ts`

## What you see

- the desktop, smaller, with a cable from the selected window to its process
- **CPU:** the running thread, its instruction, user or kernel mode, and how much of the burst is left
- **Ready and waiting threads,** in the order the current policy would pick them, and why each one waits
- **Memory:** every frame and who owns it
- **Disk and locks:** the head, waiting requests, used blocks, held locks and who waits for them
- on the side, the selected process and what the kernel did for it since your last click

## Where the events come from

Nothing is staged. Every window belongs to a simulated process. When you press a calculator key, an `input` command goes to the kernel. It arrives as a keyboard interrupt, the process wakes up, gets scheduled and does its memory references. Every step ends up in the log, and `storyFor` picks the ones for the selected process since its last interrupt. A few noisy event types are hidden here, Kernel Inspector shows all of them.

```mermaid
flowchart LR
  U[click] --> CMD[input command] --> INT[keyboard interrupt] --> RDY[READY] --> DSP[dispatched]
  DSP --> PF{page fault?} -->|yes| DSK[disk read] --> RDY
  PF -->|no| RUN[compute] --> WT[WAITING for input]
```

## "Why?"

Click an event to see what happened, why, and what was compared. `explain` only uses values the kernel attached when it made the decision: the eligible threads for a dispatch, or the candidate frames for an eviction. It has no other source, so it can't contradict the engine.

## Try this

1. Open the Text Editor with X-Ray on. Watch the page faults at the start, then type something and save.
2. Slow the clock down in the taskbar, or pause with Alt+P and step with Alt+S.
3. Type `frames 10` in the terminal and switch between windows. Apps that were quick now fault again.
4. Type `scheduler priority` and watch the ready queue change its order.

## What's real and what isn't

| Real | Simulated |
| --- | --- |
| the window and its contents | the process, its PID and its memory |
| your click | the CPU time it costs |
| the text you typed | the disk blocks it's stored in |

The UI never waits for the simulated machine. A calculation shows up right away even if the simulated CPU is busy, since freezing your actual window would just be annoying.
