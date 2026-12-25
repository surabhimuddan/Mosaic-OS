// The plain test function: the errors that the policy reports are expected here.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { open, start, watchPolicy } from './desk';

test('the security policy blocks injected code and outside connections', async ({ page }) => {
  await watchPolicy(page);
  await start(page);
  const r = await page.evaluate(async () => {
    const s = document.createElement('script');
    s.textContent = 'window.injected = true';
    document.head.append(s);
    const button = document.createElement('button');
    button.setAttribute('onclick', 'window.injected = true');
    document.body.append(button);
    button.click();
    button.remove();
    // The tool that runs this function lifts the ban on eval while it does, so try in a later task.
    const evaluated = await new Promise<boolean>((done) =>
      setTimeout(() => {
        try {
          // eslint-disable-next-line no-new-func -- being refused is the point
          done(new Function('return true')() as boolean);
        } catch {
          done(false);
        }
      }),
    );
    const sent = await fetch('https://example.com/').then(
      () => true,
      () => false,
    );
    return { injected: 'injected' in window, evaluated, sent };
  });
  expect(r).toEqual({ injected: false, evaluated: false, sent: false });
  // The connection must have failed because of the policy, not for lack of a network.
  expect((await page.evaluate(() => window.blocked)).join('\n')).toMatch(
    /connect-src https:\/\/example\.com/,
  );
});

test('charts can still be saved as images under the policy', async ({ page }) => {
  await watchPolicy(page);
  await start(page);
  const w = await open(page, 'Scheduler Lab');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    w.getByRole('button', { name: 'PNG' }).first().click(),
  ]);
  expect(
    readFileSync(await file.path())
      .subarray(1, 4)
      .toString(),
  ).toBe('PNG');
  expect(await page.evaluate(() => window.blocked)).toEqual([]);
});
