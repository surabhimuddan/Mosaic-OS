import { close, expect, open, start, test } from './desk';

/** The path a new user takes through the whole system, in one browser session. */
test('from first boot to a restored experiment', async ({ page }) => {
  await test.step('launch the desktop', async () => {
    await start(page);
    await expect(page.getByRole('main', { name: 'Desktop' })).toBeVisible();
  });

  await test.step('open Task Manager and create three processes', async () => {
    const t = await open(page, 'Task Manager');
    for (let i = 0; i < 3; i++) await t.getByRole('button', { name: 'Start a 60 ms worker' }).click();
    await expect(t.getByRole('row').filter({ hasText: 'worker' })).toHaveCount(3);
    await close(page, 'Task Manager');
  });

  await test.step('start Round Robin and see the Gantt chart move', async () => {
    const term = await open(page, 'Terminal');
    const line = term.getByRole('textbox', { name: 'Command' });
    for (const c of [
      'scheduler rr',
      'quantum 3',
      'spawn a --burst 200',
      'spawn b --burst 200',
      'spawn c --burst 200',
    ]) {
      await line.fill(c);
      await line.press('Enter');
    }
    await expect(term.getByRole('log')).toContainText(/round robin/i);
    await close(page, 'Terminal');
    const m = await open(page, 'System Monitor');
    const bars = m.locator('svg rect');
    await expect.poll(() => bars.count()).toBeGreaterThan(3);
    const before = await m.innerText();
    await expect.poll(() => m.innerText()).not.toBe(before);
    await close(page, 'System Monitor');
  });

  await test.step('changing the quantum changes the schedule', async () => {
    const s = await open(page, 'Scheduler Lab');
    await s.getByLabel('Policy').selectOption({ label: 'Round Robin' });
    const results = s.locator('table').last();
    await s.getByLabel('Quantum (ms)').fill('1');
    const short = await results.innerText();
    await s.getByLabel('Quantum (ms)').fill('50');
    await expect.poll(() => results.innerText()).not.toBe(short);
  });

  await test.step('run a comparison', async () => {
    const s = page.getByRole('dialog', { name: 'Scheduler Lab' });
    await s.getByRole('tab', { name: 'Compare policies' }).click();
    const row = (name: string) => s.getByRole('row').filter({ hasText: name }).first();
    await expect(row('First Come First Served')).toContainText('8.75');
    await expect(row('Shortest Remaining Time First')).toContainText('6.5');
    await close(page, 'Scheduler Lab');
  });

  await test.step('open the memory inspector and run a page replacement experiment', async () => {
    const m = await open(page, 'Memory Lab');
    await m.getByRole('tab', { name: 'Live memory' }).click();
    await expect(m.getByText(/of 6?\d+ frames|frames/i).first()).toBeVisible();
    await m.getByRole('tab', { name: 'Page replacement' }).click();
    await m.getByLabel(/Reference string/).fill('1 2 3 4 1 2 5 1 2 3 4 5');
    await m.getByLabel('Frames', { exact: true }).fill('4');
    await m.getByRole('combobox', { name: /^Policy/ }).selectOption('fifo');
    // Belady: ten faults with four frames.
    await expect(m.locator('.stats').first()).toContainText(/10\s*faults so far|faults so far\s*10/);
    await close(page, 'Memory Lab');
  });

  await test.step('create and save a file, and find it after a reload', async () => {
    const e = await open(page, 'Text Editor');
    await e.getByRole('textbox', { name: 'Document text' }).fill('written by the journey test');
    await e.getByRole('button', { name: 'Save as' }).click();
    const path = e.getByRole('textbox', { name: /path|save/i }).first();
    await path.fill('/home/journey.txt');
    await path.press('Enter');
    const term = await open(page, 'Terminal');
    const line = term.getByRole('textbox', { name: 'Command' });
    await expect(async () => {
      await line.fill('cat /home/journey.txt');
      await line.press('Enter');
      await expect(term.getByRole('log')).toContainText('written by the journey test', { timeout: 1000 });
    }).toPass();
    await page.waitForTimeout(1200); // files are written back to IndexedDB 600 ms after a change
    await page.reload();
    await page
      .getByRole('button', { name: 'Skip' })
      .click({ timeout: 2000 })
      .catch(() => {});
    const f = await open(page, 'Files');
    await expect(f.getByRole('button', { name: /journey\.txt/ })).toBeVisible();
    await close(page, 'Files');
  });

  await test.step('activate X-Ray and inspect real kernel events', async () => {
    await open(page, 'Text Editor');
    await page.getByRole('button', { name: 'X-Ray' }).click();
    await expect(page.getByRole('region', { name: 'X-Ray: machine room' })).toBeVisible();
    const side = page.getByRole('complementary', { name: 'X-Ray: selected process' });
    await expect(side).toContainText(/P\d+ editor/);
    await side.getByRole('button').first().click();
    await page.getByRole('button', { name: 'X-Ray' }).click();
    await close(page, 'Text Editor');
    const k = await open(page, 'Kernel Inspector');
    await k.getByLabel('Search').or(k.getByPlaceholder('e.g. page fault')).first().fill('page fault');
    await k
      .getByRole('row')
      .filter({ hasText: /page fault/i })
      .first()
      .click();
    await expect(k.getByRole('complementary', { name: 'Explanation' })).toContainText(/page/i);
    await close(page, 'Kernel Inspector');
  });

  await test.step('save an experiment and restore it', async () => {
    const s = await open(page, 'Scheduler Lab');
    await s.getByLabel('Policy').selectOption({ label: 'Round Robin' });
    await s.getByLabel('Quantum (ms)').fill('7');
    await s.getByText(/Saved experiments/).click();
    await s.getByLabel('Experiment name').fill('quantum seven');
    await s.getByRole('button', { name: 'Save input' }).click();
    await s.getByLabel('Quantum (ms)').fill('2');
    await s.getByRole('button', { name: 'Load', exact: true }).click();
    await expect(s.getByLabel('Quantum (ms)')).toHaveValue('7');
  });
});
