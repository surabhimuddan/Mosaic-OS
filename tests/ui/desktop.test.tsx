// @vitest-environment jsdom
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Os } from '../../src/desktop/Os';
import { openApp, reboot } from '../../src/desktop/controller';
import { listExperiments, loadPrefs } from '../../src/storage/db';
import { call, stopKernelClient, useKernel } from '../../src/stores/kernel';
import { setPrefs } from '../../src/stores/prefs';
import { useWindows } from '../../src/stores/windows';

// Real kernel, but on this thread because jsdom has no workers. The tests share
// one machine and depend on the order.
configure({
  asyncUtilTimeout: 3000,
  getElementError: (m) => new Error((m ?? '').split('\n')[0]),
});
const user = userEvent.setup();
const view = () => useKernel.getState().live!;
const app = (title: string) =>
  within(screen.getByRole('dialog', { name: title }));

async function open(title: string) {
  await user.click(screen.getByRole('button', { name: 'Open the launcher' }));
  await user.type(
    screen.getByRole('textbox', { name: 'Search apps' }),
    `${title}{Enter}`,
  );
  const w = await screen.findByRole('dialog', { name: title });
  await waitFor(() => expect(w).not.toHaveTextContent(/^.*Loading .*…$/));
  return within(w);
}
const close = (title: string) =>
  user.click(screen.getByRole('button', { name: `Close ${title}` }));

beforeAll(async () => {
  render(<Os />);
  await user.click(await screen.findByRole('button', { name: 'Skip' }));
  await user.click(
    await screen.findByRole('button', { name: 'Close the welcome card' }),
  );
});
afterAll(() => {
  cleanup();
  stopKernelClient();
});

describe('the desktop', { timeout: 20_000 }, () => {
  it('the welcome card can be opened again, has the right links and closes only by its cross', async () => {
    const card = () => screen.queryByRole('region', { name: 'Welcome' });
    expect(card()).toBeNull();
    const s = await open('Settings');
    await user.click(s.getByRole('tab', { name: 'Shortcuts and about' }));
    const again = s.getByRole('button', { name: 'Show the welcome card' });
    await user.click(again);
    // the card sits under the windows
    expect(useWindows.getState().windows.every((w) => w.minimized)).toBe(true);
    expect(card()).toHaveTextContent(
      'Namaste, and welcome to this OS simulator.',
    );
    expect(card()).toHaveTextContent('Surabhi Muddan');
    expect(
      within(card()!).getByRole('img', { name: 'Ren' }),
    ).toBeInTheDocument();
    const link = within(card()!).getByRole('link', { name: /LinkedIn/ });
    expect(link).toHaveAttribute(
      'href',
      'https://www.linkedin.com/in/surabhi-muddan-m210107/',
    );
    expect(card()).toHaveTextContent('Creator, MOSAIC OS');
    const video = within(card()!).getByRole('link', {
      name: 'Watch the tutorial on YouTube',
    });
    expect(video).toHaveAttribute('href', 'https://youtu.be/moZnEx3_chA');
    for (const a of [link, video]) {
      expect(a).toHaveAttribute('target', '_blank');
      expect(a).toHaveAttribute('rel', 'noopener noreferrer');
    }
    await user.click(
      within(card()!).getByRole('button', { name: 'Explore on my own' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Launcher' }),
    ).toBeInTheDocument();
    await user.keyboard('{Escape}{Escape}');
    await user.click(screen.getByRole('main', { name: 'Desktop' }));
    await open('Calculator');
    await close('Calculator');
    expect(card()).not.toBeNull();
    await user.click(
      screen.getByRole('button', { name: 'Close the welcome card' }),
    );
    expect(card()).toBeNull();
    await open('Settings');
    await close('Settings');
  });

  it('opening an app creates a process and closing it ends the process', async () => {
    await open('Calculator');
    const pid = await waitFor(() => {
      const w = useWindows
        .getState()
        .windows.find((x) => x.app === 'calculator');
      expect(w?.pid).toBeTruthy();
      return w!.pid!;
    });
    await waitFor(() =>
      expect(view().processes.find((p) => p.pid === pid)?.name).toBe('calc'),
    );
    await close('Calculator');
    expect(screen.queryByRole('dialog', { name: 'Calculator' })).toBeNull();
    await waitFor(() =>
      expect(
        view().processes.find((p) => p.pid === pid)?.terminationReason,
      ).toBe('window closed'),
    );
  });

  it('the taskbar minimises, restores and switches between windows', async () => {
    await open('Calculator');
    await open('Settings');
    const dock = within(screen.getByRole('navigation', { name: 'Apps' }));
    await user.click(
      screen.getByRole('button', { name: 'Minimise Calculator' }),
    );
    expect(
      useWindows.getState().windows.find((w) => w.app === 'calculator')
        ?.minimized,
    ).toBe(true);
    await user.click(
      dock.getByRole('button', { name: 'Calculator, minimised' }),
    );
    expect(
      useWindows.getState().windows.find((w) => w.app === 'calculator')
        ?.minimized,
    ).toBe(false);
    await user.click(
      screen.getByRole('button', { name: 'Maximise Calculator' }),
    );
    expect(
      screen.getByRole('button', { name: 'Restore Calculator' }),
    ).toBeInTheDocument();
    await close('Calculator');
  });

  it('settings switch the theme and remember it', async () => {
    const s = app('Settings');
    await user.click(await s.findByRole('radio', { name: /After Midnight/ }));
    expect(document.documentElement.dataset.theme).toBe('after-midnight');
    await waitFor(async () =>
      expect((await loadPrefs()).theme).toBe('after-midnight'),
    );
    setPrefs({ theme: 'blue-hour' });
    await close('Settings');
  });

  it('the task manager starts, inspects, suspends and terminates processes', async () => {
    const t = await open('Task Manager');
    await user.click(
      await t.findByRole('button', { name: 'Start a 60 ms worker' }),
    );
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
    await waitFor(() =>
      expect(t.getByRole('log')).toHaveTextContent(/terminal/),
    );
    await waitFor(() =>
      expect(
        useKernel.getState().fs.some((f) => f.path === '/home/shell.txt'),
      ).toBe(true),
    );
    await user.type(line, 'nonsense{Enter}');
    await waitFor(() =>
      expect(t.getByRole('log')).toHaveTextContent(/nonsense/),
    );
    await close('Terminal');
  });

  it('files shows what the terminal wrote', async () => {
    const f = await open('Files');
    expect(
      await f.findByRole('button', { name: /shell\.txt/ }),
    ).toBeInTheDocument();
    await close('Files');
  });

  it('the scheduler lab computes the textbook answers and saves experiments', async () => {
    const s = await open('Scheduler Lab');
    await s.findByRole('tab', { name: 'Compare policies' });
    await user.click(s.getByRole('tab', { name: 'Compare policies' }));
    const row = (
      await s.findByText('First Come First Served', { selector: 'strong' })
    ).closest('tr')!;
    expect(row).toHaveTextContent('8.75');
    await user.click(s.getByRole('tab', { name: 'Schedule' }));
    await user.click(await s.findByText(/Saved experiments/));
    await user.type(
      s.getByRole('textbox', { name: 'Experiment name' }),
      'mine{Enter}',
    );
    await waitFor(async () =>
      expect((await listExperiments('cpu')).map((e) => e.name)).toEqual([
        'mine',
      ]),
    );
    await user.click(await s.findByRole('button', { name: 'Load' }));
    await close('Scheduler Lab');
  });

  it('the memory lab shows the live machine', async () => {
    const m = await open('Memory Lab');
    const tab = await m.findByRole('tab', { name: 'Live memory' });
    await user.click(tab);
    expect(
      await m.findByRole('spinbutton', { name: 'Physical frames' }),
    ).toHaveValue(view().config.frames);
    await close('Memory Lab');
  });

  it('algorithm battle ranks by the chosen measure', async () => {
    const b = await open('Algorithm Battle');
    expect(
      await b.findByRole('radiogroup', { name: 'Judge by' }),
    ).toBeInTheDocument();
    await user.click(b.getByRole('tab', { name: 'Page replacement' }));
    expect(
      await b.findByText(/^Optimal/, { selector: 'strong' }),
    ).toBeInTheDocument();
    await close('Algorithm Battle');
  });

  it('the calculator starts a new number after a result, and goes on with an operator', async () => {
    const c = await open('Calculator');
    const input = await c.findByRole('textbox', { name: 'Expression' });
    await user.type(input, '2+3{Enter}7');
    expect(input).toHaveValue('7');
    await user.type(input, '{Enter}+1{Enter}');
    expect(input).toHaveValue('8');
    await close('Calculator');
  });

  it('files renames what was selected, and refuses names that are taken or not names', async () => {
    const f = await open('Files');
    await user.click(await f.findByRole('button', { name: /shell\.txt/ }));
    await user.click(f.getByRole('button', { name: 'Rename' }));
    const name = f.getByRole('textbox', { name: /New name for shell\.txt/ });
    // select another file while the form is open
    await user.click(f.getByRole('button', { name: /welcome\.txt/ }));
    for (const bad of ['a/b', '..', 'welcome.txt']) {
      await user.clear(name);
      await user.type(name, `${bad}{Enter}`);
      expect(name).toBeInTheDocument();
    }
    await user.clear(name);
    await user.type(name, 'renamed.txt{Enter}');
    const paths = () => useKernel.getState().fs.map((n) => n.path);
    await waitFor(() => expect(paths()).toContain('/home/renamed.txt'));
    expect(paths()).toContain('/home/welcome.txt');
    expect(paths()).not.toContain('/home/shell.txt');
    await close('Files');
  });

  it('a reboot leaves the text in an open editor alone', async () => {
    openApp('editor', { path: '/home/renamed.txt' });
    const area = await screen.findByRole('textbox', { name: 'Document text' });
    await waitFor(() => expect(area).toHaveValue('from-the-shell'));
    await user.type(area, ' and more');
    const epoch = useKernel.getState().epoch;
    reboot();
    await waitFor(() =>
      expect(useKernel.getState().epoch).toBeGreaterThan(epoch),
    );
    const pid = () =>
      useWindows.getState().windows.find((w) => w.app === 'editor')?.pid;
    await waitFor(() =>
      expect(view().processes.find((p) => p.pid === pid())?.state).toBe(
        'WAITING',
      ),
    );
    expect(area).toHaveValue('from-the-shell and more');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByText(/^Saved/)).toBeInTheDocument());
    expect(await call('readFile', { path: '/home/renamed.txt' })).toBe(
      'from-the-shell and more',
    );
    await close('renamed.txt – Text Editor');
  });

  it('the banker gets back what a removed process held, and reads sequences in any notation', async () => {
    const d = await open('Deadlock Lab');
    await user.click(await d.findByRole('tab', { name: /Banker/ }));
    const count = await d.findByRole('spinbutton', { name: 'Processes' });
    const available = () =>
      ['R0', 'R1', 'R2'].map(
        (r) =>
          (
            d.getByRole('textbox', {
              name: `Available ${r}`,
            }) as HTMLInputElement
          ).value,
      );
    expect(available()).toEqual(['3', '3', '2']);
    const own = d.getByRole('textbox', { name: 'Check your own sequence' });
    await user.type(own, '<P1, P3, P4, P0, P2>');
    expect(d.getByText(/^Valid\./)).toBeInTheDocument();
    await user.type(own, ' x');
    expect(d.getByText('"x" is not a process.')).toBeInTheDocument();
    await user.clear(count);
    await user.type(count, '4');
    expect(available()).toEqual(['3', '3', '4']);
    await close('Deadlock Lab');
  });

  it('exam mode checks answers and explains the solution', async () => {
    const e = await open('Exam Mode');
    await e.findByRole('button', { name: 'New problem' });
    const inputs = e.getAllByRole('textbox');
    for (const i of inputs) await user.type(i, '0');
    await user.click(e.getByRole('button', { name: 'Check answer' }));
    expect(e.getAllByText('not yet').length).toBeGreaterThan(0);
    await user.click(e.getByRole('button', { name: 'Show solution' }));
    expect(
      await e.findByRole('heading', { name: 'Solution' }),
    ).toBeInTheDocument();
    await close('Exam Mode');
  });

  it('X-Ray opens over the desktop and closes again', async () => {
    await user.click(screen.getByRole('button', { name: 'X-Ray' }));
    expect(
      await screen.findByRole('region', { name: 'X-Ray: machine room' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'X-Ray' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('region', { name: 'X-Ray: machine room' }),
      ).toBeNull(),
    );
  });
});
