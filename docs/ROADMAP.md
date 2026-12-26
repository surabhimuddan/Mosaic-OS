# Roadmap

Ideas, none of this exists yet.

## Simulator

- EDF and Rate Monotonic scheduling with deadlines and a miss counter (needs periodic arrivals and a deadline field)
- one ready queue per CPU with work stealing
- multilevel page tables in the live machine (the lab already has the access time formula)
- copy-on-write fork
- a journaling file system with a "pull the plug" button
- local replacement, to fix thrashing instead of only showing it
- priority inversion with and without inheritance
- semaphores and channels in deadlock detection

## App

- offline support with a service worker
- CSV import in the Scheduler Lab
- tests in Firefox and WebKit
- comparing two recorded runs side by side
- translations

## Not planned

- Running JavaScript, C or shell code typed by users. The terminal stays a fixed list of commands.
- Accounts or a cloud backend. It should stay free to run.
