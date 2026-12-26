import { describe, expect, it } from 'vitest';
import { Kernel } from '../../src/kernel/core/Kernel';
import { storyFor } from '../../src/features/xray/story';

describe('X-Ray story', () => {
  const k = new Kernel({ scheduler: 'rr', contextSwitchCost: 1 });
  const app = k.dispatch({
    type: 'spawn',
    spec: {
      name: 'app',
      pages: 1,
      program: [{ op: 'COMPUTE', ms: 3 }, { op: 'WAIT_INPUT' }],
    },
  });
  const other = k.dispatch({
    type: 'spawn',
    spec: { name: 'other', program: [{ op: 'COMPUTE', ms: 9 }] },
  });
  const pid = app.ok ? app.pid! : 0;
  const otherPid = other.ok ? other.pid! : 0;

  it('starts at creation, stays in order and never mixes in another process', () => {
    k.run();
    const story = storyFor(k.rec.log.items, pid);
    expect(story[0].type).toBe('PROCESS_CREATED');
    expect(story.every((e) => e.pid === pid)).toBe(true);
    expect(story.map((e) => e.seq)).toEqual(
      [...story.map((e) => e.seq)].sort((a, b) => a - b),
    );
    expect(
      storyFor(k.rec.log.items, otherPid).every((e) => e.pid === otherPid),
    ).toBe(true);
  });

  it('restarts at the latest user action, and contains only entries of the kernel log', () => {
    k.dispatch({
      type: 'input',
      pid,
      work: [{ op: 'COMPUTE', ms: 2 }],
      label: 'key',
    });
    k.run();
    const story = storyFor(k.rec.log.items, pid);
    expect(story[0]).toMatchObject({
      type: 'INTERRUPT_HANDLED',
      resource: 'keyboard',
    });
    expect(story.some((e) => e.type === 'PROCESS_DISPATCHED')).toBe(true);
    for (const e of story) expect(k.rec.log.items).toContain(e);
  });
});
