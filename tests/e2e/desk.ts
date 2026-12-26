import {
  expect,
  test as base,
  type Locator,
  type Page,
} from '@playwright/test';

// fail on any console error too
export const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ page }, use) => {
      // the analytics script only exists on Vercel
      await page.route('**/_vercel/insights/script.js', (r) =>
        r.fulfill({ contentType: 'text/javascript', body: '' }),
      );
      const problems: string[] = [];
      page.on('pageerror', (e) => problems.push(e.message));
      page.on(
        'console',
        (m) => m.type() === 'error' && problems.push(m.text()),
      );
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

declare global {
  interface Window {
    blocked: string[];
  }
}
export const watchPolicy = (page: Page) =>
  page.addInitScript(() => {
    window.blocked = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      window.blocked.push(`${e.effectiveDirective} ${e.blockedURI}`),
    );
  });

// the boot screen can be gone before the click lands
export async function skipBoot(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: 'Skip' })
    .click({ timeout: 1500 })
    .catch(() => {});
  await expect(page.getByRole('main', { name: 'Desktop' })).toBeVisible();
}

export async function start(page: Page): Promise<void> {
  await page.goto('/');
  await skipBoot(page);
  await page.getByRole('button', { name: 'Close the welcome card' }).click();
}

export async function open(page: Page, title: string): Promise<Locator> {
  await page.keyboard.press('Control+Space');
  await page.getByRole('textbox', { name: 'Search apps' }).fill(title);
  await page.keyboard.press('Enter');
  const w = page.getByRole('dialog', { name: new RegExp(`${title}$`) });
  await expect(w).toBeVisible();
  return w;
}

export const close = (page: Page, title: string) =>
  page.getByRole('button', { name: new RegExp(`^Close .*${title}$`) }).click();
