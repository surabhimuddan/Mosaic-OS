// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const FORM =
  'https://docs.google.com/forms/d/e/abc/viewform?usp=pp_url&entry.11=DETAILS';
vi.mock('../../src/apps/report/form', async (real) => ({
  ...(await real<object>()),
  REPORT_FORM: FORM,
}));

const { default: ReportApp } = await import('../../src/apps/report/ReportApp');
const { reportUrl } = await import('../../src/apps/report/form');
const { APPS } = await import('../../src/desktop/registry');
const { addWindow } = await import('../../src/stores/windows');

afterEach(cleanup);

describe('bug reports', () => {
  it('puts the details into the question that holds the placeholder, and only there', () => {
    const url = new URL(reportUrl(`${FORM}&entry.22=other`, 'a & b\nc=d'));
    expect(url.searchParams.get('entry.11')).toBe('a & b\nc=d');
    expect(url.searchParams.get('entry.22')).toBe('other');
    expect(reportUrl('https://forms.gle/xyz', 'details')).toBe(
      'https://forms.gle/xyz',
    );
  });

  it('has a real form with a question for the details', async () => {
    const real = await vi.importActual<
      typeof import('../../src/apps/report/form')
    >('../../src/apps/report/form');
    expect([
      ...new URL(reportUrl(real.REPORT_FORM, 'facts')).searchParams.values(),
    ]).toContain('facts');
  });

  it('is listed once a form is set, and passes on the error but no file names', () => {
    expect(APPS.some((a) => a.id === 'report')).toBe(true);
    addWindow('editor', { path: '/home/secret-diary.txt' });
    render(
      <ReportApp
        windowId="w"
        pid={1}
        params={{ app: 'Disk Lab', error: 'x is not defined' }}
        act={() => {}}
      />,
    );
    const link = screen.getByRole('link', { name: 'Open the report form' });
    const sent = new URL(link.getAttribute('href')!).searchParams.get(
      'entry.11',
    )!;
    expect(sent).toContain('App: Disk Lab\nError: x is not defined');
    expect(sent).toContain('Open apps: Text Editor');
    expect(sent).not.toContain('diary');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/^MOSAIC OS \d/).textContent).toBe(sent);
  });
});
