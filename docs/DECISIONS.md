# Design decisions

Why things are the way they are, and what each choice costs.

## Engine

**Discrete events instead of a tick loop.** Times are exact, nothing runs while nothing happens, and the browser's speed doesn't matter. The catch is that every duration has to be known when it starts, and cancelled events have to be recognised later.

**All state in one plain object.** `KernelState` can be copied, compared and saved with normal functions. The catch: nothing stops code from writing to it from anywhere, so the invariant checks matter.

**Journal + snapshots for time travel.** The alternatives were undo records for each event or storing every state. This is much less code, and going back costs one snapshot plus a few hundred events at most. It only works because the engine is fully deterministic.

**Snapshots share the program arrays.** Programs never change after loading. Cloning everything took 35 ms per snapshot, now it's under 0.4 ms.

**An arrival goes before a preempted process.** When both happen at the same instant, this is what most textbooks do. It changes Round Robin results, so it's written down in the docs.

**One scheduling decision per instant.** However many things ask for the scheduler at time t, it runs once, after all of them. No double dispatches, and the order of the handlers doesn't matter.

**Live kernel in a Web Worker, labs on the main thread.** Keeps the desktop smooth at full speed, but needs a message protocol. The worker has nothing to do with the simulated threads.

**Labs don't touch the live machine.** You can break anything in a lab without losing your desktop. CPU, replacement and disk logic is the same code in both.

## Models

**The live machine only does paging.** Contiguous allocation, buddy and segmentation are in the labs. One machine can't use all of them at once, and switching live would have meant three memory managers.

**Optimal replacement is lab only,** because it needs to know the future.

**One bounded channel for pipes and message queues.** They block the same way. The differences (byte streams, end-of-file) are in the docs.

**No signal handlers or sockets.** Suspend, resume and kill stand in for signals. The rest is a lot of code for little insight.

**Semaphore values never go below 0.** The queue is shown next to the value, which is easier to read than a negative number.

**A memory reference counts once, and its page stays pinned until the retry.** Otherwise fault rates come out too high, and two processes can steal each other's page forever.

**Deadlock recovery kills the process with the least CPU time** because that loses the least work. The lab picks the one with the fewest resources instead.

**Sync problems run on their own tiny VM.** Every line is atomic, so it's possible to try *every* interleaving.

## Interface

**Plain CSS with variables, no Tailwind.** The four themes are four sets of variables, and the window styles are unusual enough to need custom CSS anyway.

**Hand-written SVG charts instead of D3 or Recharts.** Gantt charts with cores, switches and faults don't really fit a chart library. It meant writing axes and tooltips myself.

**CSS transitions instead of Motion.** Enough for windows and X-Ray, and "reduced motion" is a single rule.

**X-Ray lifts the desktop** instead of opening a side panel, because the link between a window and its process is the whole point.

**Wallpapers and icons are drawn by code.** Sharp at every size and only a few KB.

**Fonts are bundled,** so there are no requests to a font service.

**Apps load on demand** for a faster first start.

## Storage and tooling

**IndexedDB through Dexie, checked with Zod.** Broken or old data gives you defaults and a notice instead of a crash.

**Only the real machine saves files,** never a replayed or branched one. The past shouldn't overwrite the present.

**The saved disk has paths, contents and read-only flags, but no block numbers.** Simple and stable, but a file can end up on other blocks after a reboot.

**TypeScript 6.0,** because the lint tools didn't support a newer major version when I set this up.

**A second, naive scheduler in the tests.** It shares no code with the kernel, so when both agree on random workloads it means something.

**All rights reserved instead of MIT.** MIT would let anyone copy and sell it. The price is that nobody can contribute or reuse it without asking.

**Strict Content-Security-Policy, no obfuscation.** The policy blocks injected scripts. Obfuscation would only slow the simulator down, and anyone determined gets around it.
