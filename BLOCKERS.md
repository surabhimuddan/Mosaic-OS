# Blockers

Nothing blocks further development. The following could not be done in the environment where this was built.

| Item | Why | What would resolve it |
| --- | --- | --- |
| Public deployment | Needs the owner's account and approval | Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| Windows | Built and tested on Linux. The npm scripts avoid shell syntax, but were not run in PowerShell | `npm install`, `npm test`, `npm run build` on Windows |
| Firefox and Safari | Only Chromium was available | Run the e2e suite with other Playwright browsers, or try it by hand |
| Real phones and tablets | Only emulated screen sizes were checked | Open the preview on a device |
| Screen readers | Only automatic rules (axe-core) and keyboard use were checked | A session with NVDA or VoiceOver |
