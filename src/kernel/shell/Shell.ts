import { plural } from '../core/text';
import type { Command, SpawnSpec } from '../core/Commands';
import { createRng } from '../core/RandomGenerator';
import {
  DISK_ALGORITHMS,
  ONLINE_REPLACEMENT,
  SCHEDULERS,
  type SystemConfig,
} from '../core/SystemConfig';
import type { Instr } from '../core/types';
import { makeProgram } from '../core/Workloads';
import type { Session } from '../debugging/Session';
import { buildView } from '../debugging/View';
import {
  VirtualFileSystem,
  baseName,
  normalizePath,
} from '../filesystem/VirtualFileSystem';
import { DISK_NAMES } from '../io/DiskScheduler';
import { runCpuLab } from '../scheduling/CpuLab';
import { POLICIES } from '../scheduling';
import { parseArgs, tokenize, type ParsedArgs } from './Tokenizer';

export interface ShellResult {
  output: string[];
  cwd: string;
  // the terminal window does these itself
  action?: 'clear' | 'exit';
  error?: boolean;
}

interface CommandDef {
  usage: string;
  help: string;
  group:
    'Processes' | 'Scheduling' | 'Memory' | 'Files' | 'Concurrency' | 'System';
  booleans?: string[];
  run: (
    a: ParsedArgs,
    words: string[],
  ) => string[] | string | { action: 'clear' | 'exit' };
}

const cell = (v: string | number, w: number, right = false) =>
  right ? String(v).padStart(w) : String(v).padEnd(w).slice(0, w);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

const SCHEDULER_ALIASES: Record<string, string> = {
  'round-robin': 'rr',
  prio: 'priority',
  'priority-p': 'priority-preemptive',
  aging: 'priority-aging',
};

// Just a table of commands. Nothing here reaches the real shell or eval.
export class Shell {
  cwd = '/home';
  readonly history: string[] = [];

  constructor(
    private readonly session: Session,
    private readonly pid: () => number,
    private readonly hostDate: () => string = () => 'unavailable',
  ) {}

  get commandNames(): string[] {
    return Object.keys(this.commands).sort();
  }

  exec(line: string): ShellResult {
    const text = line.trim();
    if (!text) return { output: [], cwd: this.cwd };
    this.history.push(text);
    if (this.history.length > 200) this.history.shift();
    try {
      const {
        words: [name = '', ...words],
        redirect,
      } = tokenize(text);
      if (redirect && (redirect.length !== 1 || !name))
        throw new Error('usage: <command> > <path>');
      if (!name) throw new Error('type a command; "help" lists them');
      if (!Object.hasOwn(this.commands, name)) {
        const near = this.commandNames.find(
          (c) =>
            c.startsWith(name) ||
            (name.length > 2 && name.startsWith(c)) ||
            distance(c, name) === 1,
        );
        return {
          output: [
            `${name}: command not found.${near ? ` Did you mean "${near}"?` : ''} Type "help" for the list.`,
          ],
          cwd: this.cwd,
          error: true,
        };
      }
      const def = this.commands[name];
      const r = def.run(parseArgs(words, def.booleans), words);
      if (typeof r === 'object' && 'action' in r)
        return { output: [], cwd: this.cwd, action: r.action };
      const output = Array.isArray(r) ? r : [r];
      return {
        output: redirect
          ? [this.writeFile(redirect[0], output.join('\n'))]
          : output,
        cwd: this.cwd,
      };
    } catch (e) {
      return {
        output: [`error: ${(e as Error).message}`],
        cwd: this.cwd,
        error: true,
      };
    }
  }

  private get k() {
    return this.session.kernel;
  }

  private do(c: Command) {
    const r = this.session.dispatch(c);
    if (!r.ok) throw new Error(r.error);
    return r;
  }

  private configure(patch: Partial<SystemConfig>) {
    this.do({ type: 'configure', patch });
  }

  private int(
    v: string | true | undefined,
    name: string,
    min: number,
    max: number,
  ): number {
    const n = Number(v);
    if (
      v === undefined ||
      v === true ||
      !Number.isInteger(n) ||
      n < min ||
      n > max
    )
      throw new Error(`${name} must be a whole number from ${min} to ${max}`);
    return n;
  }

  private pidArg(a: ParsedArgs): number {
    const raw = a.positional[0];
    if (!raw) throw new Error('give a PID; "ps" lists them');
    return this.int(raw.replace(/^p/i, ''), 'PID', 1, 1e9);
  }

  private path(a: ParsedArgs, i = 0): string {
    if (!a.positional[i]) throw new Error('missing path');
    return normalizePath(a.positional[i], this.cwd);
  }

  private writeFile(to: string, content: string): string {
    const path = normalizePath(to, this.cwd);
    this.do({
      type: 'fs',
      pid: this.pid(),
      op: { kind: 'write', path, content },
    });
    const n = new VirtualFileSystem(this.k.s.fs).get(path);
    return `${plural(n.size, 'byte')} in ${n.extent.blocks.length === 1 ? 'block' : 'blocks'} ${n.extent.blocks.join(', ') || '(none)'}`;
  }

  private spawnSpec(name: string, a: ParsedArgs): SpawnSpec {
    const { config, nextPid } = this.k.s;
    const burst =
      a.flags.burst === undefined
        ? 20
        : this.int(a.flags.burst, '--burst', 1, 5000);
    const pages =
      a.flags.memory === undefined
        ? 4
        : this.int(a.flags.memory, '--memory', 0, 128);
    const io =
      a.flags.io === undefined
        ? 0
        : a.flags.io === true
          ? 6
          : this.int(a.flags.io, '--io', 1, 1000);
    // seeded, so a replay creates the same program
    const rng = createRng(config.seed * 31 + nextPid);
    return {
      name,
      priority:
        a.flags.priority === undefined
          ? 5
          : this.int(a.flags.priority, '--priority', 0, 99),
      queueClass:
        a.flags.queue === undefined
          ? 0
          : this.int(a.flags.queue, '--queue', 0, 4),
      pages,
      program: makeProgram(rng, {
        burst,
        pages,
        pageSize: config.pageSize,
        refEvery: 3,
        ioEvery: io,
        disk: Boolean(a.flags.disk),
      }),
    };
  }

  private table(
    rows: (string | number)[][],
    widths: number[],
    rightCols: number[] = [],
  ): string[] {
    return rows.map((r) =>
      r
        .map((v, i) => cell(v, widths[i], rightCols.includes(i)))
        .join(' ')
        .trimEnd(),
    );
  }

  private readonly commands: Record<string, CommandDef> = {
    help: {
      usage: 'help [command]',
      help: 'List commands, or explain one',
      group: 'System',
      run: (a) => {
        const name = a.positional[0];
        if (name) {
          if (!Object.hasOwn(this.commands, name))
            throw new Error(`no command "${name}"`);
          return [
            `usage: ${this.commands[name].usage}`,
            this.commands[name].help,
          ];
        }
        const out: string[] = [];
        for (const g of [
          'Processes',
          'Scheduling',
          'Memory',
          'Files',
          'Concurrency',
          'System',
        ] as const) {
          out.push(g);
          for (const [n, c] of Object.entries(this.commands))
            if (c.group === g) out.push(`  ${n.padEnd(12)} ${c.help}`);
        }
        return [
          ...out,
          '',
          'Any output can go to a file: ls > list.txt',
          'Try: spawn compiler --burst 24 --priority 2 --memory 8 --io',
        ];
      },
    },
    clear: {
      usage: 'clear',
      help: 'Clear the screen',
      group: 'System',
      run: () => ({ action: 'clear' }),
    },
    exit: {
      usage: 'exit',
      help: 'Close this terminal',
      group: 'System',
      run: () => ({ action: 'exit' }),
    },
    echo: {
      usage: 'echo <text> [> path]',
      help: 'Print text, or put it in a file with >',
      group: 'System',
      run: (_a, words) => words.join(' '),
    },
    date: {
      usage: 'date',
      help: 'Virtual clock and host date',
      group: 'System',
      run: () => [
        `virtual time: ${this.k.s.now} ms`,
        `host date:    ${this.hostDate()}`,
      ],
    },
    whoami: {
      usage: 'whoami',
      help: 'Current user',
      group: 'System',
      run: () => 'student',
    },
    history: {
      usage: 'history',
      help: 'Commands typed so far',
      group: 'System',
      run: () =>
        this.history.map((h, i) => `${String(i + 1).padStart(4)}  ${h}`),
    },
    systeminfo: {
      usage: 'systeminfo',
      help: 'Configuration of the simulated machine',
      group: 'System',
      run: () => {
        const c = this.k.s.config;
        return [
          'MOSAIC OS, an educational simulation (not a real kernel)',
          `CPU       ${plural(c.cores, 'core')}, ${POLICIES[c.scheduler].name}${POLICIES[c.scheduler].usesQuantum ? `, quantum ${c.quantum} ms` : ''}`,
          `Switch    ${c.contextSwitchCost} ms per context switch, ${c.syscallCost} ms per system call`,
          `Memory    ${c.frames} frames × ${c.pageSize} B = ${(c.frames * c.pageSize) / 1024} KB, ${c.replacement} replacement`,
          `TLB       ${plural(c.tlbEntries, 'entry', 'entries')}, ${c.tlbPolicy}, ${c.tlbAsid ? 'tagged' : 'flushed on switch'}`,
          `Disk      ${c.cylinders} cylinders, ${DISK_NAMES[c.diskAlgorithm]}`,
          `Files     ${c.fsBlocks} blocks × ${c.fsBlockSize} B, ${c.fileAllocation} allocation`,
          `Seed      ${c.seed}`,
        ];
      },
    },
    trace: {
      usage: 'trace <pid> [count]',
      help: 'Recent kernel events of a process',
      group: 'System',
      run: (a) => {
        const pid = this.pidArg(a);
        const n = a.positional[1]
          ? this.int(a.positional[1], 'count', 1, 200)
          : 15;
        const ev = this.k.rec.log.items.filter((e) => e.pid === pid).slice(-n);
        return ev.length
          ? ev.map(
              (e) =>
                `${String(e.time).padStart(6)}  ${e.type.padEnd(24)} ${e.message}`,
            )
          : `no recorded events for P${pid}`;
      },
    },

    ps: {
      usage: 'ps [-a]',
      help: 'List processes (-a includes finished ones)',
      group: 'Processes',
      booleans: ['a'],
      run: (a) => {
        const v = buildView(this.k);
        const rows = v.processes.filter(
          (p) => a.flags.a || p.state !== 'TERMINATED',
        );
        return this.table(
          [
            ['PID', 'PPID', 'NAME', 'STATE', 'PRI', 'CPU', 'WAIT', 'PAGES'],
            ...rows.map((p) => [
              p.pid,
              p.ppid,
              p.name,
              p.state,
              p.priority,
              p.cpu,
              p.waiting,
              `${p.resident}/${p.pages}`,
            ]),
          ],
          [4, 4, 16, 17, 3, 6, 6, 7],
          [0, 1, 4, 5, 6, 7],
        );
      },
    },
    top: {
      usage: 'top',
      help: 'Processes by CPU time, with load summary',
      group: 'Processes',
      run: () => {
        const v = buildView(this.k);
        const s = v.system;
        return [
          `t=${v.now} ms  busy ${pct(s.utilization)}  switching ${pct(s.overhead)}  idle ${pct(s.idleShare)}`,
          `ready ${v.ready.length}  switches ${s.contextSwitches}  faults ${v.counters.pageFaults}`,
          ...this.table(
            [
              ['PID', 'NAME', 'STATE', 'CPU ms', 'SHARE'],
              ...v.processes
                .filter((p) => p.state !== 'TERMINATED')
                .sort((x, y) => y.cpu - x.cpu)
                .slice(0, 12)
                .map((p) => [
                  p.pid,
                  p.name,
                  p.state,
                  p.cpu,
                  pct(v.now ? p.cpu / v.now : 0),
                ]),
            ],
            [4, 16, 17, 7, 7],
            [0, 3, 4],
          ),
        ];
      },
    },
    spawn: {
      usage:
        'spawn <name> [--burst ms] [--memory pages] [--priority n] [--io [every ms]] [--disk] [--queue n] [--count n]',
      help: 'Create a simulated process',
      group: 'Processes',
      booleans: ['disk'],
      run: (a) => {
        const name = a.positional[0];
        if (!name || !/^[\w.-]{1,20}$/.test(name))
          throw new Error(
            'give a name of up to 20 letters, digits, dots or dashes',
          );
        const n =
          a.flags.count === undefined
            ? 1
            : this.int(a.flags.count, '--count', 1, 20);
        return Array.from({ length: n }, (_, i) => {
          const spec = this.spawnSpec(n > 1 ? `${name}${i + 1}` : name, a);
          return `P${this.do({ type: 'spawn', spec }).pid} ${spec.name} created`;
        });
      },
    },
    fork: {
      usage: 'fork [depth]',
      help: 'Start a process that calls fork() depth times (makes 2^depth processes)',
      group: 'Processes',
      run: (a) => {
        const depth = a.positional[0]
          ? this.int(a.positional[0], 'depth', 1, 5)
          : 1;
        const program: Instr[] = [
          ...Array.from(
            { length: depth },
            () => [{ op: 'COMPUTE', ms: 1 }, { op: 'FORK' }] as Instr[],
          ).flat(),
          { op: 'COMPUTE', ms: 4 },
          { op: 'WAIT_CHILD' },
        ];
        const r = this.do({
          type: 'spawn',
          spec: { name: 'forker', program, pages: 1 },
        });
        return `P${r.pid} will fork ${plural(depth, 'time')}: ${2 ** depth} processes in total. Watch with "ps" or the Task Manager tree.`;
      },
    },
    kill: {
      usage: 'kill <pid>',
      help: 'Terminate a process',
      group: 'Processes',
      run: (a) => (
        this.do({
          type: 'kill',
          pid: this.pidArg(a),
          reason: 'killed from the terminal',
        }),
        `P${this.pidArg(a)} terminated`
      ),
    },
    suspend: {
      usage: 'suspend <pid>',
      help: 'Suspend a process and swap it out',
      group: 'Processes',
      run: (a) => (
        this.do({ type: 'suspend', pid: this.pidArg(a) }),
        `P${this.pidArg(a)} suspended`
      ),
    },
    resume: {
      usage: 'resume <pid>',
      help: 'Resume a suspended process',
      group: 'Processes',
      run: (a) => (
        this.do({ type: 'resume', pid: this.pidArg(a) }),
        `P${this.pidArg(a)} resumed`
      ),
    },
    nice: {
      usage: 'nice <pid> <priority>',
      help: 'Change priority',
      group: 'Processes',
      run: (a) => {
        const priority = this.int(a.positional[1], 'priority', 0, 99);
        this.do({ type: 'nice', pid: this.pidArg(a), priority });
        return `P${this.pidArg(a)} now has priority ${priority}`;
      },
    },
    reap: {
      usage: 'reap',
      help: 'Remove finished processes from the table',
      group: 'Processes',
      run: () =>
        `${plural(Number(this.do({ type: 'reap' }).value), 'process', 'processes')} removed`,
    },

    scheduler: {
      usage: `scheduler [${SCHEDULERS.join('|')}]`,
      help: 'Show or change the CPU scheduling policy',
      group: 'Scheduling',
      run: (a) => {
        const raw = a.positional[0];
        const { scheduler } = this.k.s.config;
        if (!raw)
          return [
            `current: ${POLICIES[scheduler].name}`,
            ...SCHEDULERS.map((s) => `  ${s.padEnd(20)} ${POLICIES[s].name}`),
          ];
        const id = SCHEDULERS.find(
          (s) => s === (SCHEDULER_ALIASES[raw] ?? raw),
        );
        if (!id)
          throw new Error(
            `unknown policy "${raw}". Choose one of ${SCHEDULERS.join(', ')}`,
          );
        this.configure({ scheduler: id });
        return `scheduler: ${POLICIES[id].name}`;
      },
    },
    quantum: {
      usage: 'quantum [ms]',
      help: 'Show or change the Round Robin quantum',
      group: 'Scheduling',
      run: (a) => {
        if (!a.positional[0]) return `quantum: ${this.k.s.config.quantum} ms`;
        const quantum = this.int(a.positional[0], 'quantum', 1, 1000);
        this.configure({ quantum });
        return `quantum: ${quantum} ms`;
      },
    },
    benchmark: {
      usage: 'benchmark',
      help: 'Compare policies on an isolated copy of a mixed workload',
      group: 'Scheduling',
      run: () => {
        const jobs = [
          { name: 'editor', arrival: 0, bursts: [3, 8, 3, 8, 2], priority: 1 },
          { name: 'compiler', arrival: 1, bursts: [24], priority: 3 },
          { name: 'player', arrival: 2, bursts: [5, 6, 5], priority: 2 },
          { name: 'backup', arrival: 3, bursts: [14], priority: 4 },
        ];
        const rows = SCHEDULERS.map((s) => {
          const m = runCpuLab(jobs, {
            scheduler: s,
            quantum: this.k.s.config.quantum,
            contextSwitchCost: 1,
          }).system;
          return [
            POLICIES[s].short,
            m.avgWaiting!.toFixed(2),
            m.avgTurnaround!.toFixed(2),
            m.avgResponse!.toFixed(2),
            m.contextSwitches,
            pct(m.utilization),
          ];
        });
        return [
          'Isolated run: editor, compiler, player and backup, 1 ms per switch',
          ...this.table(
            [
              ['POLICY', 'WAIT', 'TURNAROUND', 'RESPONSE', 'SWITCHES', 'CPU'],
              ...rows,
            ],
            [8, 7, 10, 8, 8, 7],
            [1, 2, 3, 4, 5],
          ),
        ];
      },
    },

    free: {
      usage: 'free',
      help: 'Physical memory summary',
      group: 'Memory',
      run: () => {
        const { frames } = this.k.s.memory;
        const kernel = frames.filter((f) => f.kernel).length;
        const used = frames.filter((f) => f.pid !== null).length;
        const kb = (n: number) => `${(n * this.k.s.config.pageSize) / 1024} KB`;
        return this.table(
          [
            ['', 'FRAMES', 'SIZE'],
            ['total', frames.length, kb(frames.length)],
            ['kernel', kernel, kb(kernel)],
            ['used', used, kb(used)],
            [
              'free',
              frames.length - kernel - used,
              kb(frames.length - kernel - used),
            ],
          ],
          [8, 8, 10],
          [1, 2],
        );
      },
    },
    mem: {
      usage: 'mem',
      help: 'Frame map: who owns each frame',
      group: 'Memory',
      run: () => {
        const cells = this.k.s.memory.frames.map((f) =>
          f.kernel
            ? 'kern '
            : f.pid === null
              ? '  .  '
              : `${f.pid}:${f.page}${f.dirty ? '*' : ''}`.padEnd(5),
        );
        const out: string[] = [];
        for (let i = 0; i < cells.length; i += 8)
          out.push(
            `${String(i).padStart(3)}  ${cells.slice(i, i + 8).join(' ')}`,
          );
        return [...out, 'pid:page, * = dirty'];
      },
    },
    frames: {
      usage: 'frames [count]',
      help: 'Show or change the number of physical frames',
      group: 'Memory',
      run: (a) => {
        if (!a.positional[0])
          return `${plural(this.k.s.config.frames, 'frame')}, ${this.k.s.config.kernelFrames} reserved by the kernel`;
        const frames = this.int(a.positional[0], 'frames', 2, 256);
        this.do({ type: 'resizeFrames', frames });
        return `physical memory is now ${frames} frames`;
      },
    },
    pages: {
      usage: 'pages <pid> | pages policy <name>',
      help: 'Page table of a process, or change the replacement policy',
      group: 'Memory',
      run: (a) => {
        if (a.positional[0] === 'policy') {
          const id = ONLINE_REPLACEMENT.find((r) => r === a.positional[1]);
          if (!id)
            throw new Error(
              `choose one of ${ONLINE_REPLACEMENT.join(', ')} (optimal needs the future, so a live kernel cannot use it)`,
            );
          this.configure({ replacement: id });
          return `replacement policy: ${id}`;
        }
        const pid = this.pidArg(a);
        const table = this.k.s.memory.tables.get(pid);
        if (!table) throw new Error(`P${pid} has no page table`);
        return this.table(
          [
            ['PAGE', 'FRAME', 'PRESENT', 'DIRTY', 'REF', 'SLOT'],
            ...table.map((e, i) => [
              i,
              e.frame ?? '-',
              e.present ? 1 : 0,
              e.dirty ? 1 : 0,
              e.referenced ? 1 : 0,
              e.slot,
            ]),
          ],
          [5, 6, 8, 6, 4, 5],
          [0, 1, 2, 3, 4, 5],
        );
      },
    },

    pwd: {
      usage: 'pwd',
      help: 'Print the working directory',
      group: 'Files',
      run: () => this.cwd,
    },
    cd: {
      usage: 'cd [path]',
      help: 'Change directory',
      group: 'Files',
      run: (a) => {
        const p = a.positional[0] ? this.path(a) : '/home';
        new VirtualFileSystem(this.k.s.fs).getDir(p);
        this.cwd = p;
        return [];
      },
    },
    ls: {
      usage: 'ls [-l] [path]',
      help: 'List a directory',
      group: 'Files',
      booleans: ['l'],
      run: (a) => {
        const p = a.positional[0] ? this.path(a) : this.cwd;
        const items = new VirtualFileSystem(this.k.s.fs).list(p);
        if (!items.length) return '(empty)';
        if (!a.flags.l)
          return items
            .map((n) => (n.type === 'dir' ? `${n.name}/` : n.name))
            .join('  ');
        return this.table(
          items.map((n) => [
            n.type === 'dir' ? 'd' : '-',
            n.writable ? 'rw' : 'r-',
            n.size,
            `i${n.id}`,
            n.name + (n.type === 'dir' ? '/' : ''),
            n.extent.blocks.length ? `[${n.extent.blocks.join(' ')}]` : '',
          ]),
          [1, 2, 7, 5, 24, 60],
          [2],
        );
      },
    },
    mkdir: {
      usage: 'mkdir <path>',
      help: 'Create a directory',
      group: 'Files',
      run: (a) => (
        this.do({
          type: 'fs',
          pid: this.pid(),
          op: { kind: 'mkdir', path: this.path(a) },
        }),
        []
      ),
    },
    touch: {
      usage: 'touch <path>',
      help: 'Create an empty file',
      group: 'Files',
      run: (a) => (
        this.do({
          type: 'fs',
          pid: this.pid(),
          op: { kind: 'touch', path: this.path(a) },
        }),
        []
      ),
    },
    cat: {
      usage: 'cat <path>',
      help: 'Print a file',
      group: 'Files',
      run: (a) =>
        (
          this.do({
            type: 'fs',
            pid: this.pid(),
            op: { kind: 'read', path: this.path(a) },
          }).value ?? ''
        ).split('\n'),
    },
    write: {
      usage: 'write <path> <text>',
      help: 'Replace the contents of a file',
      group: 'Files',
      run: (_a, words) => {
        if (words.length < 2) throw new Error('usage: write <path> <text>');
        return this.writeFile(words[0], words.slice(1).join(' '));
      },
    },
    rm: {
      usage: 'rm [-r] <path>',
      help: 'Delete a file, or a directory with -r',
      group: 'Files',
      booleans: ['r'],
      run: (a) => (
        this.do({
          type: 'fs',
          pid: this.pid(),
          op: {
            kind: 'remove',
            path: this.path(a),
            recursive: Boolean(a.flags.r),
          },
        }),
        []
      ),
    },
    mv: {
      usage: 'mv <from> <to>',
      help: 'Rename or move',
      group: 'Files',
      run: (a) => {
        const from = this.path(a);
        const to = this.path(a, 1);
        // moving onto a folder means into it
        const into =
          from !== to &&
          new VirtualFileSystem(this.k.s.fs).lookup(to)?.type === 'dir';
        this.do({
          type: 'fs',
          pid: this.pid(),
          op: {
            kind: 'rename',
            from,
            to: into ? normalizePath(baseName(from), to) : to,
          },
        });
        return [];
      },
    },
    chmod: {
      usage: 'chmod <+w|-w> <path>',
      help: 'Allow or forbid writing',
      group: 'Files',
      run: (_a, words) => {
        if (!/^[+-]w$/.test(words[0] ?? '') || !words[1])
          throw new Error('usage: chmod <+w|-w> <path>');
        this.do({
          type: 'fs',
          pid: this.pid(),
          op: {
            kind: 'chmod',
            path: normalizePath(words[1], this.cwd),
            writable: words[0] === '+w',
          },
        });
        return [];
      },
    },
    disk: {
      usage: `disk [${DISK_ALGORITHMS.join('|')}]`,
      help: 'Disk status, or change the disk scheduler',
      group: 'Files',
      run: (a) => {
        const id = a.positional[0];
        if (id) {
          const algo = DISK_ALGORITHMS.find((d) => d === id.replace('-', ''));
          if (!algo)
            throw new Error(`choose one of ${DISK_ALGORITHMS.join(', ')}`);
          this.configure({ diskAlgorithm: algo });
          return `disk scheduler: ${DISK_NAMES[algo]}`;
        }
        const { disk: d, config, fs } = this.k.s;
        return [
          `${DISK_NAMES[config.diskAlgorithm]}, head at cylinder ${d.head}, moving ${d.direction === 1 ? 'up' : 'down'}`,
          `served ${d.served}, total movement ${d.headMovement} cylinders, queue [${d.queue.map((r) => r.cylinder).join(', ')}]`,
          `blocks used ${fs.bitmap.filter(Boolean).length} of ${fs.bitmap.length}`,
        ];
      },
    },

    resources: {
      usage: 'resources',
      help: 'Locks, semaphores and channels',
      group: 'Concurrency',
      run: () => {
        const v = buildView(this.k);
        const who = (tid: number) => this.k.procs.tlabel(this.k.thread(tid));
        const out = [
          ...v.mutexes.map(
            (m) =>
              `mutex ${m.name}: ${m.owner === null ? 'free' : `held by ${who(m.owner)}`}${m.waiters.length ? `, waiting: ${m.waiters.map(who).join(', ')}` : ''}`,
          ),
          ...v.semaphores.map(
            (x) =>
              `semaphore ${x.name} = ${x.value}${x.waiters.length ? `, waiting: ${x.waiters.map(who).join(', ')}` : ''}`,
          ),
          ...v.channels.map(
            (c) =>
              `channel ${c.name}: ${c.buffer.length}/${c.capacity} buffered`,
          ),
        ];
        return out.length
          ? out
          : 'no locks, semaphores or channels exist yet; try "deadlock create"';
      },
    },
    deadlock: {
      usage: 'deadlock [create|recover]',
      help: 'Check for deadlock, stage one, or recover',
      group: 'Concurrency',
      run: (a) => {
        if (a.positional[0] === 'create') {
          for (const spec of deadlockPair()) this.do({ type: 'spawn', spec });
          return 'alice and bob will take two locks in opposite order. Run "deadlock" in a moment.';
        }
        if (a.positional[0] === 'recover')
          return `P${this.do({ type: 'recoverDeadlock' }).pid} was terminated to break the cycle`;
        const v = buildView(this.k);
        return v.deadlock
          ? `DEADLOCK: ${[...v.deadlock, v.deadlock[0]].join(' → ')}. Use "deadlock recover".`
          : 'no deadlock: the wait-for graph has no cycle';
      },
    },
  };
}

// two locks taken in opposite order
export function deadlockPair(): SpawnSpec[] {
  const side = (name: string, first: string, second: string): SpawnSpec => ({
    name,
    pages: 2,
    program: [
      { op: 'COMPUTE', ms: 2 },
      { op: 'ACQUIRE', name: first },
      { op: 'SLEEP', ms: 10 },
      { op: 'ACQUIRE', name: second },
      { op: 'COMPUTE', ms: 3 },
      { op: 'RELEASE', name: second },
      { op: 'RELEASE', name: first },
    ],
  });
  return [
    side('alice', 'printer-lock', 'scanner-lock'),
    side('bob', 'scanner-lock', 'printer-lock'),
  ];
}

// Levenshtein, for "did you mean"
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        next[j - 1] + 1,
        row[j] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length];
}
