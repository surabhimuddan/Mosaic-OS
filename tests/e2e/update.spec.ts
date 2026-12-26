// not from ./desk, the missing file logs console errors on purpose
import { expect, test } from '@playwright/test';
import { open, start } from './desk';

test('a tab from before an update offers to reload', async ({ page }) => {
  await start(page);
  await page.route(/assets\/SchedulerApp/, (r) =>
    r.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' }),
  );
  const w = await open(page, 'Scheduler Lab');
  await expect(w.getByRole('alert')).toContainText('could not be loaded');

  await page.unroute(/assets\/SchedulerApp/);
  await w.getByRole('button', { name: 'Reload' }).click();
  await page.getByRole('button', { name: 'Close the welcome card' }).click();
  const again = await open(page, 'Scheduler Lab');
  await expect(again.getByRole('tab').first()).toBeVisible();
});
