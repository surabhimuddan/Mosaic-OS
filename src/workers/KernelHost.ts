import type { LogEvent } from '../kernel/core/EventTypes';
import { Kernel } from '../kernel/core/Kernel';
import { checkInvariants } from '../kernel/debugging/Invariants';
import { Session, fingerprint } from '../kernel/debugging/Session';
import { buildView, diffViews } from '../kernel/debugging/View';
import { VirtualFileSystem, exportImage } from '../kernel/filesystem/VirtualFileSystem';
import { Recorder } from '../kernel/metrics/Timeline';
import { Shell } from '../kernel/shell/Shell';
import type { FsNode, HostApi, HostMessage, HostMethod, HostRequest } from './protocol';

/** Virtual ms per real second at speed 1. Slow enough to watch a 4 ms quantum pass. */
export const BASE_RATE = 20;
/** Speed value meaning "as fast as the time budget allows". */
export const MAX_SPEED = 0;
const POST_INTERVAL = 90;
/** Real ms of simulation per tick, so requests are answered promptly even at maximum speed. */
const BUDGET = 14;
const KEEP_FINISHED = 40;

/**
 * Owns the live session and paces virtual time against real time. It knows nothing about workers:
 * the worker file and the tests both drive it through `handle` and `tick`.
 */
export class KernelHost {
  private session = new Session({});
  private shells = new Map<string, { shell: Shell; pid: number; date: string }>();
  private playing = false;
  private speed = 1;
  private epoch = 0;
  private panic: string | null = null;
  private lastTick: number;
  /** Fraction of a virtual ms not yet simulated. */
  private carry = 0;
  private lastPost = -Infinity;
  private dirty = false;
  private reset = true;
  private sent = { log: 0, gantt: 0, samples: 0, fs: -1 };
  private spent = 0;
  private spentSince: number;

  constructor(
    private readonly post: (m: HostMessage) => void,
    private readonly clock: () => number = () => performance.now(),
  ) {
    this.lastTick = clock();
    this.spentSince = this.lastTick;
  }

  handle(req: HostRequest): void {
    try {
      const f = this.methods[req.method] as (a: HostRequest['args']) => unknown;
      const value = f(req.args);
      this.post({ kind: 'response', id: req.id, ok: true, value });
    } catch (e) {
      this.post({ kind: 'response', id: req.id, ok: false, error: (e as Error).message });
    }
    if (this.dirty) this.publish();
  }

  /** Called about 30 times a second. */
  tick(): void {
    const now = this.clock();
    // After a suspended tab wakes up, continue from here instead of catching up on minutes.
    const dt = Math.min(now - this.lastTick, 200);
    this.lastTick = now;
    if (this.playing) this.advance(dt, now);
    if (this.dirty && now - this.lastPost >= POST_INTERVAL) this.publish();
  }

  private advance(dt: number, startedAt: number): void {
    const { session } = this;
    const max = this.speed === MAX_SPEED;
    this.carry += (dt / 1000) * BASE_RATE * (max ? 50 : this.speed);
    const before = session.step;
    const time = session.kernel.s.now;
    const target = time + Math.floor(this.carry);
    try {
      for (;;) {
        const n = session.advanceTo(target, 100);
        const done = n <= 100 && session.kernel.s.now >= target;
        if (done) {
          this.carry -= target - time;
          // At maximum speed keep going while there is work, up to the budget.
          if (!max || !session.kernel.queue.hasForegroundWork() || this.clock() - startedAt > BUDGET) break;
          session.advanceTo(session.kernel.queue.peek()!.time, 100);
        } else if (this.clock() - startedAt > BUDGET) {
          this.carry = 0;
          break;
        }
      }
      this.housekeeping();
    } catch (e) {
      this.panic = (e as Error).message;
      this.playing = false;
    }
    this.spent += this.clock() - startedAt;
    if (session.step !== before || session.kernel.s.now !== time) this.dirty = true;
  }

  /** Finished processes stay visible for a while, then the table is trimmed. */
  private housekeeping(): void {
    let finished = 0;
    for (const p of this.session.kernel.s.processes.values())
      if (p.completedAt !== null && p.reaped) finished++;
    if (finished > KEEP_FINISHED) this.session.dispatch({ type: 'reap' });
  }

  publish(): void {
    const { kernel } = this.session;
    const { rec } = kernel;
    const now = this.clock();
    const fresh = <T>(ring: { items: T[]; dropped: number }, from: number): T[] =>
      ring.items.slice(Math.max(0, from - ring.dropped));
    const fsChanged = this.sent.fs !== kernel.s.fs.version;
    const hostLoad = now > this.spentSince ? this.spent / (now - this.spentSince) : 0;
    this.post({
      kind: 'update',
      epoch: this.epoch,
      reset: this.reset,
      view: buildView(kernel),
      log: fresh(rec.log, this.sent.log),
      gantt: fresh(rec.gantt, this.sent.gantt),
      samples: fresh(rec.samples, this.sent.samples),
      fs: fsChanged || this.reset ? listFs(kernel) : undefined,
      playing: this.playing,
      speed: this.speed,
      hostLoad,
      panic: this.panic,
    });
    const total = (r: { items: unknown[]; dropped: number }) => r.items.length + r.dropped;
    this.sent = {
      log: total(rec.log),
      gantt: total(rec.gantt),
      samples: total(rec.samples),
      fs: kernel.s.fs.version,
    };
    this.lastPost = now;
    this.spent = 0;
    this.spentSince = now;
    this.dirty = false;
    this.reset = false;
  }

  private replace(session: Session): void {
    this.session = session;
    this.shells.clear();
    this.epoch++;
    this.carry = 0;
    this.panic = null;
    this.reset = true;
    this.dirty = true;
    this.sent = { log: 0, gantt: 0, samples: 0, fs: -1 };
  }

  private readonly methods: { [M in HostMethod]: (a: HostApi[M]['args']) => HostApi[M]['result'] } = {
    boot: ({ config, image, setup }) => {
      const s = new Session(config);
      let lost: string[] = [];
      if (image) {
        const r = s.dispatch({ type: 'loadFs', image });
        if (!r.ok) throw new Error(r.error);
        lost = r.value ? r.value.split('\n') : [];
      }
      for (const c of setup ?? []) {
        const r = s.dispatch(c);
        if (!r.ok) throw new Error(r.error);
      }
      this.replace(s);
      return { lost };
    },
    command: ({ command }) => {
      this.dirty = true;
      return this.session.dispatch(command);
    },
    shell: ({ term, pid, line, date }) => {
      let t = this.shells.get(term);
      if (!t) {
        const created: { shell: Shell; pid: number; date: string } = { pid, date, shell: undefined as never };
        created.shell = new Shell(
          this.session,
          () => created.pid,
          () => created.date,
        );
        this.shells.set(term, (t = created));
      }
      t.pid = pid;
      t.date = date;
      this.dirty = true;
      return t.shell.exec(line);
    },
    commandNames: () => new Shell(this.session, () => 0).commandNames,
    play: ({ playing }) => {
      if (this.panic && playing) throw new Error('the kernel has panicked; reboot first');
      this.playing = playing;
      this.lastTick = this.clock();
      this.dirty = true;
      return null;
    },
    speed: ({ speed }) => {
      if (!(speed >= 0 && speed <= 100)) throw new Error('invalid speed');
      this.speed = speed;
      this.dirty = true;
      return null;
    },
    stepEvent: () => {
      this.playing = false;
      this.session.stepEvent();
      this.dirty = true;
      return null;
    },
    stepInstruction: () => {
      this.playing = false;
      this.session.stepInstruction();
      this.dirty = true;
      return null;
    },
    peek: ({ step }) => {
      const at = (n: number) => {
        const rec = new Recorder();
        rec.enabled = false;
        return structuredClone(buildView(new Kernel(this.session.stateAt(n), rec)));
      };
      const target = Math.max(0, Math.min(step, this.session.step));
      const view = at(target);
      const events: LogEvent[] = this.session.kernel.rec.log.items.filter((e) => e.step === target);
      return { view, events, diff: target > 0 ? diffViews(at(target - 1), view) : [] };
    },
    save: ({ name }) => this.session.save(name),
    restore: ({ run }) => {
      const s = Session.restore(run);
      this.playing = false;
      this.replace(s);
      return { exact: fingerprint(s.kernel.s) === run.fingerprint };
    },
    branch: ({ step }) => {
      const s = this.session.branch(step);
      this.playing = false;
      this.replace(s);
      return null;
    },
    readFile: ({ path }) => new VirtualFileSystem(this.session.kernel.s.fs).getFile(path).content,
    image: () => exportImage(this.session.kernel.s.fs),
    invariants: () => checkInvariants(this.session.kernel.s),
  };
}

function listFs(k: Kernel): FsNode[] {
  const { inodes, root } = k.s.fs;
  const out: FsNode[] = [];
  const walk = (id: number, path: string, parent: string) => {
    const n = inodes.get(id)!;
    out.push({
      id,
      path,
      parent,
      name: n.name,
      type: n.type,
      size: n.size,
      createdAt: n.createdAt,
      modifiedAt: n.modifiedAt,
      writable: n.writable,
      blocks: n.extent.blocks,
      indexBlock: n.extent.indexBlock,
      strategy: n.strategy,
    });
    if (n.type === 'dir')
      for (const [name, child] of Object.entries(n.entries).sort(([a], [b]) => (a < b ? -1 : 1)))
        walk(child, path === '/' ? `/${name}` : `${path}/${name}`, path);
  };
  walk(root, '/', '');
  return out;
}
