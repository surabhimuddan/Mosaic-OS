import { useEffect, useState } from 'react';
import { loadPrefs } from '../storage/db';
import { startKernelClient, useKernel } from '../stores/kernel';
import { prefersReducedMotion, usePrefs } from '../stores/prefs';
import { loadProgress } from '../stores/progress';
import { Button } from '../ui/controls';
import { BootScreen, type BootStep } from './BootScreen';
import { Desktop } from './Desktop';
import { bootMachine, startDesktop } from './controller';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Starting takes a tenth of a second. Shown for only that long, this screen looks like a fault, so it stays readable. */
const BOOT_MS = 3000;
/** One line after the other, although most are ready at once. */
const LINE_MS = 380;

/** Module-level so that React's development double mount cannot boot two machines. */
let booting: Promise<void> | null = null;

export function Os() {
  const theme = usePrefs((p) => p.theme);
  const motion = usePrefs((p) => p.motion);
  const failure = useKernel((s) => s.failure);
  const [steps, setSteps] = useState<BootStep[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  /** The machine and its files are there; what remains is fonts and the animation. */
  const [usable, setUsable] = useState(false);
  /** Remembered, so that an early click on Skip counts as soon as there is something to show. */
  const [skipped, setSkipped] = useState(false);
  const ready = finished || (skipped && usable);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.motion = prefersReducedMotion(motion) ? 'reduced' : 'full';
  }, [theme, motion]);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      const started = performance.now();
      /** Each line of the boot screen is a real operation with its measured duration. */
      const step = async (label: string, work: () => Promise<string | void> | string | void) => {
        const t = performance.now();
        const detail = await work();
        const now = performance.now();
        setSteps((s) => [
          ...s,
          {
            label,
            detail: detail || undefined,
            ms: now - t,
            delay: Math.max(0, started + (s.length + 1) * LINE_MS - now),
          },
        ]);
      };
      await step('Open local storage', async () => {
        usePrefs.setState(await loadPrefs());
        await loadProgress();
      });
      await step('Start the kernel worker', () => startKernelClient());
      await step('Boot the simulated machine', async () => {
        await bootMachine();
        const v = useKernel.getState().live;
        return v
          ? `${v.config.frames} frames, ${v.config.scheduler} scheduler, seed ${v.config.seed}`
          : undefined;
      });
      await step('Mount the virtual file system', () => {
        const { live } = useKernel.getState();
        return live ? `${live.fs.usedBlocks} of ${live.fs.totalBlocks} blocks in use` : undefined;
      });
      setUsable(true);
      await step('Load fonts', async () => void (await Promise.race([document.fonts?.ready, wait(1500)])));
      await wait(Math.max(700, BOOT_MS - (performance.now() - started)));
    };
    booting ??= run();
    booting.then(() => alive && setFinished(true)).catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => (ready ? startDesktop() : undefined), [ready]);

  const problem = error ?? failure;
  if (problem)
    return (
      <main className="fatal">
        <h1>MOSAIC OS could not start</h1>
        <p>{problem}</p>
        <p className="muted">
          Reload the page. If it happens again, your browser may block web workers for this site.
        </p>
        <Button kind="primary" onClick={() => location.reload()}>
          Reload
        </Button>
      </main>
    );
  return ready ? <Desktop /> : <BootScreen steps={steps} onSkip={() => setSkipped(true)} />;
}
