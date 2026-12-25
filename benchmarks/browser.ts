/**
 * Interface responsiveness in a real browser: `npm run build && npm run benchmark:browser`.
 * Counts frames and long tasks on the main thread while the kernel worker is busy.
 */
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4181, strictPort: true } });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
const results: Record<string, unknown> = {};
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  // tsx wraps named functions in this helper, which the page does not have.
  await page.addInitScript('globalThis.__name = (f) => f');
  const t0 = Date.now();
  await page.goto('http://127.0.0.1:4181/');
  await page
    .getByRole('button', { name: 'Skip' })
    .click({ timeout: 3000 })
    .catch(() => {});
  await page.getByRole('button', { name: 'Explore on my own' }).click();
  results['first interaction after navigation, ms'] = Date.now() - t0;
  const open = async (title: string) => {
    await page.keyboard.press('Control+Space');
    await page.getByRole('textbox', { name: 'Search apps' }).fill(title);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(700);
  };
  const measure = async (name: string) => {
    const r = await page.evaluate(
      () =>
        new Promise<{ fps: number; p95: number; worst: number; longTasks: number }>((done) => {
          const gaps: number[] = [];
          let long = 0;
          const o = new PerformanceObserver((l) => (long += l.getEntries().length));
          o.observe({ entryTypes: ['longtask'] });
          const start = performance.now();
          let last = start;
          const frame = (t: number) => {
            gaps.push(t - last);
            last = t;
            if (t - start < 4000) return requestAnimationFrame(frame);
            o.disconnect();
            gaps.sort((a, b) => a - b);
            const at = (q: number) => Math.round(gaps[Math.floor(q * (gaps.length - 1))] * 10) / 10;
            done({
              fps: Math.round((1000 * gaps.length) / (t - start)),
              p95: at(0.95),
              worst: at(1),
              longTasks: long,
            });
          };
          requestAnimationFrame(frame);
        }),
    );
    results[name] = r;
    console.log(
      `${name.padEnd(48)} ${r.fps} frames/s, 95% of frames within ${r.p95} ms, worst ${r.worst} ms, ${r.longTasks} long tasks`,
    );
  };
  await measure('idle desktop, 1x');
  await open('Terminal');
  const line = page.getByRole('textbox', { name: 'Command' });
  await line.fill('spawn load --burst 5000 --memory 8 --count 12');
  await line.press('Enter');
  await open('System Monitor');
  await measure('12 busy processes and System Monitor, 1x');
  await page.getByRole('combobox', { name: 'Simulation speed' }).selectOption('10');
  await measure('the same at 10x');
  await page.getByRole('combobox', { name: 'Simulation speed' }).selectOption('0');
  await measure('the same at maximum speed');
  await page.getByRole('button', { name: 'X-Ray' }).click();
  await measure('X-Ray at maximum speed');
} finally {
  await browser.close();
  await server.close();
}
writeFileSync(new URL('./browser-results.json', import.meta.url), `${JSON.stringify(results, null, 2)}\n`);
console.log('\nWrote benchmarks/browser-results.json');
process.exit(0);
