# Project state

**Phase:** 10 of 10, delivery. The planned scope is complete; what is left needs a person or is optional ([TASKS.md](TASKS.md)).

## Architecture in four lines

1. `src/kernel`: a deterministic discrete-event kernel in plain TypeScript. One state object, changed only by events and journaled commands.
2. `src/workers`: the live kernel in a Web Worker. It paces virtual time and posts views about 11 times per second.
3. `src/desktop`, `src/apps`, `src/ui`: React windows. Each app window is bound to a simulated process.
4. `src/features`: labs, challenges, exam generator, experiments and X-Ray. They use isolated engines or the live view.

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Implemented and verified

Everything in the table of [README.md](README.md). How each part was verified is in [TEST_REPORT.md](TEST_REPORT.md).

## Implemented, not verified

- Behaviour on Windows, Firefox, Safari, real phones and with screen readers.
- The hosting files for Vercel and the GitHub Pages instructions: written from the platforms' conventions, never deployed.

## Known issues

- The read-only flag of a file is lost at reboot. Block positions may change too.
- Two tabs share one storage; the last save wins.
- More in [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Last successful commands

`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`, `npm run experiments`, `npm run benchmark`. Results in [TEST_REPORT.md](TEST_REPORT.md).

## Next executable task

Earliest Deadline First scheduling: add a policy next to `src/kernel/scheduling/Priority.ts`, a `deadline` field for processes, a miss counter in `src/kernel/metrics/MetricsCollector.ts`, golden cases first.

## If you continue this project

Read this file, then [DECISIONS.md](DECISIONS.md) and [docs/CODEBASE_TOUR.md](docs/CODEBASE_TOUR.md). Run `npm test` before changing anything.
