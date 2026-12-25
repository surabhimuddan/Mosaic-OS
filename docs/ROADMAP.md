# Roadmap

Ideas only. Nothing on this page exists yet, unless it says so.

## Next, by value for learning

1. **EDF and Rate Monotonic scheduling** with deadlines and a miss counter. Needs periodic arrivals and one new field per process.
2. **Per-CPU ready queues** with work stealing, to show the cost of migration.
3. **Multilevel page tables** in the live machine; the access-time formula for k levels already exists.
4. **Copy-on-write fork**: shared frames with reference counts.
5. **Journaled file system** with a "pull the plug" button and recovery.
6. **Local replacement and working-set admission control**, to cure thrashing instead of only showing it.
7. **Priority inversion** demonstration with and without inheritance.
8. **Semaphore and channel cycles** in deadlock detection.

## Application

- Offline support through a service worker.
- Import of a workload from CSV in the Scheduler Lab.
- Tests in Firefox and WebKit.
- A comparison of two recorded runs side by side.
- Translations.

## Deliberately not planned

- Executing user-written JavaScript, C or shell code. The terminal is a fixed command table for safety.
- Accounts or a cloud back end. The project should stay free to run.
- Pretending to be a real kernel.
