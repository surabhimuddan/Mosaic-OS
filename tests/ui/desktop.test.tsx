// @vitest-environment jsdom
import { cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Os } from '../../src/desktop/Os';
import { listExperiments, loadPrefs } from '../../src/storage/db';
import { stopKernelClient, useKernel } from '../../src/stores/kernel';
import { setPrefs } from '../../src/stores/prefs';
import { useWindows } from '../../src/stores/windows';

/**
 * The whole desktop in jsdom with the real kernel behind it, running in this thread because jsdom has
 * no workers. The tests share one booted machine and run in order, like a person using it.
 */
configure({ asyncUtilTimeout: 3000, getElementError: (m) => new Error((m ?? '').split('\n')[0]) });
const user = userEvent.setup();
const view = () => useKernel.getState().live!;
const app = (title: string) => within(screen.getByRole('dialog', { name: title }));

async function open(title: string) {
  await user.click(screen.getByRole('button', { name: 'Open the launcher' }));
  await user.type(screen.getByRole('textbox', { name: 'Search apps' }), `${title}{Enter}`);
  const w = await screen.findByRole('dialog', { name: title });
  // Apps are compiled when they are first opened, which takes seconds on a busy computer.
  await waitFor(() => expect(w).not.toHaveTextContent(/^.*Loading .*…$/), { timeout: 12_000 });
  return within(w);
}
const close = (title: string) => user.click(screen.getByRole('button', { name: `Close ${title}` }));

beforeAll(async () => {
  render(<Os />);
  await user.click(await screen.findByRole('button', { name: 'Skip' }));
  await user.click(await screen.findByRole('button', { name: 'Explore on my own' }));
});
afterAll(() => {
  cleanup();
  stopKernelClient();
});

describe('the desktop', { timeout: 20_000 }, () => {
  it('opening an app creates a process and closing it ends the process', async () => {
    await open('Calculator');
    const pid = await waitFor(() => {
      const w = useWindows.getState().windows.find((x) => x.app === 'calculator');
      expect(w?.pid).toBeTruthy();
      return w!.pid!;
    });
    await waitFor(() => expect(view().processes.find((p) => p.pid === pid)?.name).toBe('calc'));
    await close('Calculator');
    expect(screen.queryByRole('dialog', { name: 'Calculator' })).toBeNull();
    await waitFor(() =>
      expect(view().processes.find((p) => p.pid === pid)?.terminationReason).toBe('window closed'),
    );
  });

  it('the taskbar minimises, restores and switches between windows', async () => {
    await open('Calculator');
    await open('Settings');
    const dock = within(screen.getByRole('navigation', { name: 'Apps' }));
    await user.click(screen.getByRole('button', { name: 'Minimise Calculator' }));
    expect(useWindows.getState().windows.find((w) => w.app === 'calculator')?.minimized).toBe(true);
    await user.click(dock.getByRole('button', { name: 'Calculator, minimised' }));
    expect(useWindows.getState().windows.find((w) => w.app === 'calculator')?.minimized).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Maximise Calculator' }));
    expect(screen.getByRole('button', { name: 'Restore Calculator' })).toBeInTheDocument();
    await close('Calculator');
  });

  it('settings switch the theme and remember it', async () => {
    const s = app('Settings');
    await user.click(await s.findByRole('radio', { name: /After Midnight/ }));
    expect(document.documentElement.dataset.theme).toBe('after-midnight');
    await waitFor(async () => expect((await loadPrefs()).theme).toBe('after-midnight'));
    setPrefs({ theme: 'blue-hour' });
    await close('Settings');
  });

  it('the task manager starts, inspects, suspends and terminates processes', async () => {
    const t = await open('Task Manager');
    await user.click(await t.findByRole('button', { name: 'Start a 60 ms worker' }));
    await user.click(await t.findByText('worker'));
    await t.findByText(/Process control block: P\d+ worker/);
    const worker = () => view().processes.find((p) => p.name === 'worker')!;
    await user.click(t.getByRole('button', { name: 'Suspend' }));
    await waitFor(() => expect(worker().state).toMatch(/^SUSPENDED/));
    await user.click(await t.findByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(worker().state).not.toMatch(/^SUSPENDED/));
    await user.click(t.getByRole('button', { name: 'Terminate' }));
    await waitFor(() => expect(worker().state).toBe('TERMINATED'));
    await close('Task Manager');
  });

  it('terminal commands act on the same machine as the windows', async () => {
    const t = await open('Terminal');
    const line = await t.findByRole('textbox', { name: 'Command' });
    await user.type(line, 'echo from-the-shell > /home/shell.txt{Enter}');
    await user.type(line, 'ps{Enter}');
    await waitFor(() => expect(t.getByRole('log')).toHaveTextContent(/terminal/));
    await waitFor(() => expect(useKernel.getState().fs.some((f) => f.path === '/home/shell.txt')).toBe(true));
    await user.type(line, 'nonsense{Enter}');
    await waitFor(() => expect(t.getByRole('log')).toHaveTextContent(/nonsense/));
    await close('Terminal');
  });

  it('files shows what the terminal wrote', async () => {
    const f = await open('Files');
    expect(await f.findByRole('button', { name: /shell\.txt/ })).toBeInTheDocument();
    await close('Files');
  });

  it('the scheduler lab computes the textbook answers and saves experiments', async () => {
    const s = await open('Scheduler Lab');
    await s.findByRole('tab', { name: 'Compare policies' });
    await user.click(s.getByRole('tab', { name: 'Compare policies' }));
    const row = (await s.findByText('First Come First Served', { selector: 'strong' })).closest('tr')!;
    expect(row).toHaveTextContent('8.75');
    await user.click(s.getByRole('tab', { name: 'Schedule' }));
    await user.click(await s.findByText(/Saved experiments/));
    await user.type(s.getByRole('textbox', { name: 'Experiment name' }), 'mine{Enter}');
    await waitFor(async () => expect((await listExperiments('cpu')).map((e) => e.name)).toEqual(['mine']));
    await user.click(await s.findByRole('button', { name: 'Load' }));
    await close('Scheduler Lab');
  });

  it('the memory lab shows the live machine', async () => {
    const m = await open('Memory Lab');
    const tab = await m.findByRole('tab', { name: 'Live memory' });
    await user.click(tab);
    expect(await m.findByRole('spinbutton', { name: 'Physical frames' })).toHaveValue(view().config.frames);
    await close('Memory Lab');
  });

  it('algorithm battle ranks by the chosen measure', async () => {
    const b = await open('Algorithm Battle');
    expect(await b.findByRole('radiogroup', { name: 'Judge by' })).toBeInTheDocument();
    await user.click(b.getByRole('tab', { name: 'Page replacement' }));
    expect(await b.findByText(/^Optimal/, { selector: 'strong' })).toBeInTheDocument();
    await close('Algorithm Battle');
  });

  it('exam mode checks answers and explains the solution', async () => {
    const e = await open('Exam Mode');
    await e.findByRole('button', { name: 'New problem' });
    const inputs = e.getAllByRole('textbox');
    for (const i of inputs) await user.type(i, '0');
    await user.click(e.getByRole('button', { name: 'Check answer' }));
    expect(e.getAllByText('not yet').length).toBeGreaterThan(0);
    await user.click(e.getByRole('button', { name: 'Show solution' }));
    expect(await e.findByRole('heading', { name: 'Solution' })).toBeInTheDocument();
    await close('Exam Mode');
  });

  it('X-Ray opens over the desktop and closes again', async () => {
    await user.click(screen.getByRole('button', { name: 'X-Ray' }));
    expect(await screen.findByRole('region', { name: 'X-Ray: machine room' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'X-Ray' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'X-Ray: machine room' })).toBeNull());
  });
});
