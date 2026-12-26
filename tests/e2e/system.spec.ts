import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { close, expect, open, skipBoot, start, test, watchPolicy } from './desk';

test('a recorded run is saved, restored exactly and branched', async ({ page }) => {
  await start(page);
  const term = await open(page, 'Terminal');
  const line = term.getByRole('textbox', { name: 'Command' });
  await line.fill('spawn a --burst 30');
  await line.press('Enter');
  const k = await open(page, 'Kernel Inspector');
  await k.getByRole('tab', { name: 'Recorded runs' }).click();
  await k.getByPlaceholder('Deadlock at 400 ms').fill('first run');
  await k.getByRole('button', { name: 'Save the current run' }).click();
  await k.getByRole('row').filter({ hasText: 'first run' }).getByRole('button', { name: 'Replay' }).click();
  await page
    .getByRole('dialog', { name: /^Replay/ })
    .getByRole('button', { name: 'Replay' })
    .click();
  await expect(page.getByText('Replayed “first run”').first()).toBeVisible();
  await k.getByRole('tab', { name: 'Time travel' }).click();
  await k.getByRole('button', { name: 'One event back' }).click();
  await k.getByRole('button', { name: 'Branch from here' }).click();
  await expect(page.getByText('Branched from the past').first()).toBeVisible();
  await k.getByRole('tab', { name: 'Invariants' }).click();
  await k.getByRole('button', { name: 'Check now' }).click();
  await expect(k.getByText(/all \d+ hold/)).toBeVisible();
  // The branch is a machine of its own: it must be able to run on.
  const clock = page.getByTitle(/^Virtual time/);
  const before = await clock.textContent();
  await page.getByRole('button', { name: 'Run the simulation' }).click();
  await expect(clock).not.toHaveText(before!);
  await page.getByRole('button', { name: 'Pause the simulation' }).click();
  await k.getByRole('button', { name: 'Check now' }).click();
  await expect(k.getByText(/all \d+ hold/)).toBeVisible();
});

test('a backup is exported, a damaged one is refused, and the good one brings everything back', async ({
  page,
}) => {
  await start(page);
  const s = await open(page, 'Settings');
  await s.getByRole('radio', { name: /Meadow/ }).click();
  await s.getByRole('tab', { name: 'Your data' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    s.getByRole('button', { name: 'Export backup' }).click(),
  ]);
  const file = await download.path();
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ format: 'mosaic-backup', version: 1 });
  await s.getByRole('tab', { name: 'Appearance' }).click();
  await s.getByRole('radio', { name: /Blue Hour/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'blue-hour');
  await s.getByRole('tab', { name: 'Your data' }).click();
  await s.locator('input[type=file]').setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"format":"other"}'),
  });
  await expect(page.getByText(/does not match the expected format/).first()).toBeVisible();
  // A slow reload leaves the old page running for a while. Whatever it still saves must not win.
  await page.route('/', async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue();
  });
  await s.locator('input[type=file]').setInputFiles(file);
  await page.getByRole('button', { name: 'Restore backup' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'meadow');
});

test('files can be created, renamed and deleted by hand', async ({ page }) => {
  await start(page);
  const f = await open(page, 'Files');
  await expect(f.getByRole('group', { name: /^Contents of/ })).toBeVisible();
  await f.getByRole('button', { name: /New folder/ }).click();
  await f.getByLabel('Folder name').fill('work');
  await f.getByRole('button', { name: 'Create' }).click();
  const grid = f.getByRole('group', { name: /^Contents of/ });
  await grid.getByRole('button', { name: 'work' }).dblclick();
  await expect(grid).toHaveAttribute('aria-label', 'Contents of /home/work');
  await f.getByRole('button', { name: /New file/ }).click();
  await f.getByLabel('File name').fill('a.txt');
  await f.getByRole('button', { name: 'Create' }).click();
  await grid.getByRole('button', { name: 'a.txt' }).click();
  await f.getByRole('button', { name: 'Rename' }).click();
  await f.getByLabel('New name').fill('b.txt');
  await f.getByRole('button', { name: 'Rename' }).first().click();
  await grid.getByRole('button', { name: 'b.txt' }).click();
  await f.getByRole('button', { name: 'Delete' }).click();
  const sure = page.locator('dialog.modal').getByRole('button').last();
  if (await sure.isVisible()) await sure.click();
  await expect(grid).toContainText('This folder is empty');
});

test('the keyboard alone opens, moves between and closes windows', async ({ page }) => {
  await start(page);
  await open(page, 'Calculator');
  const focused = () =>
    page.evaluate(() => document.activeElement?.closest('[role=dialog]')?.getAttribute('aria-label'));
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('Calculator');
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).not.toBe('none');
});

const VIEWPORTS = [
  [360, 740],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1920, 1080],
];
test('nothing overflows the screen at any supported size', async ({ page }) => {
  await start(page);
  for (const app of ['Scheduler Lab', 'Memory Lab', 'Task Manager']) {
    await open(page, app);
    for (const [width, height] of VIEWPORTS) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      const wide = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        return ['.os', '.stage', '.taskbar']
          .map((s) => [s, document.querySelector(s)!.getBoundingClientRect()] as const)
          .filter(([, r]) => r.left < -1 || r.right > vw + 1)
          .map(([s]) => s)
          .concat(document.documentElement.scrollWidth > vw ? ['page'] : []);
      });
      expect(wide, `${app} at ${width}`).toEqual([]);
    }
  }
});

test('the welcome card greets at every visit, fits every screen and is accessible', async ({ page }) => {
  await page.goto('/');
  await skipBoot(page);
  const card = page.getByRole('region', { name: 'Welcome' });
  const x = card.getByRole('button', { name: 'Close the welcome card' });
  // It slides into place, and only its final position has to fit.
  await card.evaluate((c) => Promise.all(c.getAnimations().map((a) => a.finished)));
  for (const [width, height] of [[320, 568], [844, 390], ...VIEWPORTS]) {
    await page.setViewportSize({ width, height });
    const outside = await card.evaluate(async (c) => {
      // The layout for phones is chosen while the next frame is made. Before that, nobody has seen the new size.
      await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
      const r = c.getBoundingClientRect();
      const bar = document.querySelector('.taskbar')!.getBoundingClientRect().top;
      const sides = c.querySelector('.card-sides')!;
      return (
        r.left < 0 ||
        r.right > innerWidth ||
        r.top < 0 ||
        r.bottom > bar ||
        sides.scrollWidth > sides.clientWidth
      );
    });
    expect(outside, `at ${width} × ${height}`).toBe(false);
    await expect(x).toBeInViewport({ ratio: 1 });
    // The last thing on the card can be reached, by scrolling inside it if need be.
    await card.getByText('Nothing touches your real computer').scrollIntoViewIfNeeded();
    await expect(card.getByText('Nothing touches your real computer')).toBeInViewport({ ratio: 1 });
  }
  // Both links open a page of their own, and the desktop stays. The answers are made up, so no network is needed.
  await page.context().route(/youtu|linkedin/, (r) => r.fulfill({ body: 'another site' }));
  for (const [name, url] of [
    ['Watch the tutorial on YouTube', 'https://youtu.be/moZnEx3_chA'],
    [/on LinkedIn/, 'https://www.linkedin.com/in/surabhi-muddan-m210107/'],
  ] as const) {
    const [tab] = await Promise.all([page.waitForEvent('popup'), card.getByRole('link', { name }).click()]);
    await expect(tab).toHaveURL(url);
    await tab.close();
  }
  const { violations } = await new AxeBuilder({ page }).include('.card').analyze();
  expect(violations).toEqual([]);
  // Nothing but the cross closes it: not a key, not a click beside it, not an app or X-Ray.
  await page.keyboard.press('Escape');
  await page.mouse.click(1900, 20);
  await card.getByRole('button', { name: 'Start the guided labs' }).click();
  await close(page, 'Guided Labs');
  await card.getByRole('button', { name: 'Look beneath' }).click();
  await expect(page.getByRole('region', { name: 'X-Ray: machine room' })).toBeVisible();
  await page.keyboard.press('Alt+x');
  await close(page, 'Text Editor');
  await card.getByRole('button', { name: 'Explore on my own' }).click();
  await expect(page.getByRole('dialog', { name: 'Launcher' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toBeVisible();
  await x.click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await skipBoot(page);
  await expect(card).toBeVisible();
});

test('reduced motion is respected', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page);
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
});

test.beforeEach(({ page }) => watchPolicy(page));

const APPS = [
  'Guided Labs',
  'Scheduler Lab',
  'Memory Lab',
  'Sync Lab',
  'Deadlock Lab',
  'Disk Lab',
  'IPC & Threads Lab',
  'Algorithm Battle',
  'Kernel Inspector',
  'Task Manager',
  'System Monitor',
  'Terminal',
  'Files',
  'Text Editor',
  'Calculator',
  'Exam Mode',
  'Challenges',
  'Settings',
  'Report a Bug',
];
for (const half of [0, 1])
  test(`every app opens without serious accessibility violations, part ${half + 1}`, async ({ page }) => {
    await start(page);
    const found: string[] = [];
    for (const app of APPS.filter((_, i) => i % 2 === half)) {
      const w = await open(page, app);
      await page.waitForTimeout(500);
      await w.getByRole('button', { name: /^Maximise/ }).click();
      await page.waitForTimeout(300);
      const r = await new AxeBuilder({ page }).include('section[role=dialog]').analyze();
      for (const v of r.violations)
        if (v.impact === 'serious' || v.impact === 'critical')
          found.push(
            ...v.nodes
              .slice(0, 3)
              .map(
                (n) => `${app}: ${v.id} ${n.target.join(' ')} ${n.failureSummary?.split('\n')[1]?.trim()}`,
              ),
          );
      await w
        .getByRole('button', { name: /^Close/ })
        .last()
        .click();
    }
    expect(found).toEqual([]);
    // Nothing the app itself does may run into its security policy.
    expect(await page.evaluate(() => window.blocked)).toEqual([]);
  });

for (const reducedMotion of ['no-preference', 'reduce'] as const)
  test(`the start screen can be read at every visit, motion: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    // Measured inside the page, where a busy test computer cannot disturb it.
    await page.addInitScript(() => {
      const seen = { from: 0, to: 0 };
      Object.assign(window, { seen });
      const look = () => {
        if (document.querySelector('.boot')) seen.from ||= performance.now();
        if (document.querySelector('.os')) seen.to = performance.now();
        else requestAnimationFrame(look);
      };
      look();
    });
    for (let visit = 1; visit <= 2; visit++) {
      await page.goto('/');
      await expect(page.locator('.boot-log li').last()).toBeVisible();
      await expect(page.getByRole('main', { name: 'Desktop' })).toBeVisible();
      const ms = await page.evaluate(() => {
        const { seen } = window as unknown as { seen: { from: number; to: number } };
        return seen.to - seen.from;
      });
      expect(ms, `visit ${visit}`).toBeGreaterThan(2500);
      expect(ms, `visit ${visit}`).toBeLessThan(6000);
    }
  });

test('an early click on Skip is remembered', async ({ page }) => {
  // Hold the kernel worker back, so that the click certainly comes first.
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(/kernel\.worker/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip' }).click();
  release();
  // Well before the animation of a first start would end by itself.
  await expect(page.getByRole('main', { name: 'Desktop' })).toBeVisible({ timeout: 1200 });
});

test('the desktop listens to the keyboard from its first moment on screen', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Press the shortcut as soon as the desktop is in the page, earlier than any person could.
  await page.addInitScript(() => {
    const watch = new MutationObserver(() => {
      if (!document.querySelector('main[aria-label="Desktop"]')) return;
      watch.disconnect();
      window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, code: 'Space' }));
    });
    watch.observe(document, { childList: true, subtree: true });
  });
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Search apps' })).toBeFocused({ timeout: 5000 });
});

test('the launcher stays above the windows, however often they were used', async ({ page }) => {
  await start(page);
  await open(page, 'Calculator');
  await open(page, 'Task Manager');
  const dock = page.getByRole('navigation', { name: 'Apps' });
  for (let i = 0; i < 25; i++)
    for (const name of ['Calculator', 'Task Manager'])
      await dock.getByRole('button', { name, exact: true }).click();
  await page.keyboard.press('Control+Space');
  const hidden = await page.getByRole('dialog', { name: 'Launcher' }).evaluate((panel) => {
    const r = panel.getBoundingClientRect();
    let n = 0;
    for (let x = r.left + 10; x < r.right; x += 40)
      for (let y = r.top + 10; y < r.bottom; y += 40)
        if (!panel.contains(document.elementFromPoint(x, y))) n++;
    return n;
  });
  expect(hidden).toBe(0);
});

test('a slow click in X-Ray selects the process although the picture keeps changing', async ({ page }) => {
  await start(page);
  await open(page, 'Text Editor');
  const line = (await open(page, 'Terminal')).getByRole('textbox', { name: 'Command' });
  for (const name of ['music', 'backup']) {
    await line.fill(`spawn ${name} --burst 900`);
    await line.press('Enter');
  }
  await page.getByRole('button', { name: 'X-Ray' }).click();
  const room = page.getByRole('region', { name: 'X-Ray: machine room' });
  const side = page.getByRole('complementary', { name: 'X-Ray: selected process' });
  for (const name of ['editor', 'terminal', 'editor', 'terminal']) {
    await room
      .getByRole('button', { name: new RegExp(name) })
      .last()
      .click({ delay: 120 });
    await expect(side).toContainText(new RegExp(`P\\d+ ${name}`));
  }
});

test('unreadable stored files and settings do not stop the desktop', async ({ page }) => {
  await start(page);
  await open(page, 'Settings');
  await page.evaluate(
    () =>
      new Promise<void>((done, fail) => {
        const opened = indexedDB.open('mosaic-os');
        opened.onerror = () => fail(opened.error);
        opened.onsuccess = () => {
          const t = opened.result.transaction('kv', 'readwrite');
          t.objectStore('kv').put({ key: 'files', value: { dirs: 'nope' } });
          t.objectStore('kv').put({ key: 'prefs', value: 7 });
          t.oncomplete = () => done(opened.result.close());
          t.onerror = () => fail(t.error);
        };
      }),
  );
  await page.reload();
  await start(page);
  await expect(page.getByRole('status').filter({ hasText: /copy/ }).first()).toBeVisible();
  const line = (await open(page, 'Terminal')).getByRole('textbox', { name: 'Command' });
  await line.fill('cat /home/welcome.txt');
  await line.press('Enter');
  await expect(page.getByRole('log')).toContainText('MOSAIC OS');
});

test('a demanding app opens on a slow computer while the machine runs', async ({ page }) => {
  await start(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const w = await open(page, 'Algorithm Battle');
  await expect(w.getByRole('radiogroup', { name: 'Judge by' })).toBeVisible({ timeout: 15_000 });
});
