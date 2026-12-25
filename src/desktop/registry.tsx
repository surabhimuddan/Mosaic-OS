import type { ComponentType } from 'react';
import { REPORT_FORM } from '../apps/report/form';
import type { Instr } from '../kernel/core/types';
import { deferred } from './deferred';

export interface AppProps {
  windowId: string;
  /** PID of the simulated process behind this window; null until the kernel has created it. */
  pid: number | null;
  /** Launch parameters, for example a file to open or a lab topic. */
  params: Record<string, string>;
  /** Charge simulated work to this app's process. The interface never waits for it. */
  act: (label: string, work: Instr[]) => void;
}

export interface AppDef {
  id: string;
  title: string;
  /** Name of the simulated process. */
  process: string;
  description: string;
  group: 'System' | 'Everyday' | 'Labs' | 'Learn';
  component: ComponentType<AppProps>;
  size: [number, number];
  /** Pages in the simulated address space. */
  pages: number;
  /** CPU ms used while starting. */
  startup: number;
  /** A second window makes sense, for example two terminals. */
  multiple?: boolean;
  desktop?: boolean;
  dock?: boolean;
  keywords?: string;
}

const app = (
  d: Omit<AppDef, 'component'>,
  load: () => Promise<{ default: ComponentType<AppProps> }>,
): AppDef => ({
  ...d,
  component: deferred(load, <div className="empty">Loading {d.title}…</div>),
});

export const APPS: AppDef[] = [
  app(
    {
      id: 'guide',
      title: 'Guided Labs',
      process: 'labs',
      description: 'Twenty hands-on lessons, from processes to file allocation',
      group: 'Learn',
      size: [980, 660],
      pages: 4,
      startup: 6,
      desktop: true,
      dock: true,
      keywords: 'learn lesson course tutorial',
    },
    () => import('../apps/guide/GuideApp'),
  ),
  app(
    {
      id: 'scheduler',
      title: 'Scheduler Lab',
      process: 'sched-lab',
      description: 'Gantt charts for ten CPU scheduling policies',
      group: 'Labs',
      size: [1000, 660],
      pages: 4,
      startup: 6,
      desktop: true,
      dock: true,
      keywords: 'cpu gantt round robin fcfs sjf srtf',
    },
    () => import('../apps/scheduler/SchedulerApp'),
  ),
  app(
    {
      id: 'memory',
      title: 'Memory Lab',
      process: 'mem-lab',
      description: 'Paging, replacement, TLB, allocation and segmentation',
      group: 'Labs',
      size: [1000, 660],
      pages: 5,
      startup: 6,
      desktop: true,
      dock: true,
      keywords: 'inspector page frame lru fifo optimal belady buddy fit',
    },
    () => import('../apps/memory/MemoryApp'),
  ),
  app(
    {
      id: 'sync',
      title: 'Sync Lab',
      process: 'sync-lab',
      description: 'Races, Peterson, semaphores and the classic problems',
      group: 'Labs',
      size: [980, 660],
      pages: 3,
      startup: 5,
      desktop: true,
      keywords: 'concurrency mutex semaphore dining philosophers producer consumer race threads',
    },
    () => import('../apps/sync/SyncApp'),
  ),
  app(
    {
      id: 'deadlock',
      title: 'Deadlock Lab',
      process: 'deadlock-lab',
      description: 'Resource graphs, detection, recovery and the Banker',
      group: 'Labs',
      size: [980, 660],
      pages: 3,
      startup: 5,
      desktop: true,
      keywords: 'banker safe rag resource allocation graph coffman',
    },
    () => import('../apps/deadlock/DeadlockApp'),
  ),
  app(
    {
      id: 'disk',
      title: 'Disk Lab',
      process: 'disk-lab',
      description: 'Head movement, file allocation, polling and interrupts',
      group: 'Labs',
      size: [980, 640],
      pages: 3,
      startup: 5,
      keywords: 'scan sstf look clook file allocation contiguous linked indexed io',
    },
    () => import('../apps/disk/DiskApp'),
  ),
  app(
    {
      id: 'ipc',
      title: 'IPC & Threads Lab',
      process: 'ipc-lab',
      description: 'Pipes, shared memory, fork and threads on a private kernel',
      group: 'Labs',
      size: [980, 640],
      pages: 3,
      startup: 5,
      keywords: 'process fork wait zombie message pipe signal',
    },
    () => import('../apps/ipc/IpcApp'),
  ),
  app(
    {
      id: 'battle',
      title: 'Algorithm Battle',
      process: 'battle',
      description: 'Same input, every algorithm, side by side',
      group: 'Labs',
      size: [960, 640],
      pages: 4,
      startup: 6,
      desktop: true,
      keywords: 'compare comparison benchmark',
    },
    () => import('../apps/battle/BattleApp'),
  ),
  app(
    {
      id: 'inspector',
      title: 'Kernel Inspector',
      process: 'inspector',
      description: 'Event log, explanations, time travel and invariants',
      group: 'System',
      size: [1000, 640],
      pages: 4,
      startup: 4,
      desktop: true,
      dock: true,
      keywords: 'time travel replay events why debug history',
    },
    () => import('../apps/inspector/InspectorApp'),
  ),
  app(
    {
      id: 'tasks',
      title: 'Task Manager',
      process: 'taskmgr',
      description: 'Every simulated process, with controls',
      group: 'System',
      size: [860, 520],
      pages: 3,
      startup: 4,
      desktop: true,
      dock: true,
      keywords: 'process kill suspend pcb priority',
    },
    () => import('../apps/tasks/TaskManagerApp'),
  ),
  app(
    {
      id: 'monitor',
      title: 'System Monitor',
      process: 'sysmon',
      description: 'CPU, memory, disk and queues over time',
      group: 'System',
      size: [900, 620],
      pages: 3,
      startup: 4,
      keywords: 'performance chart utilisation',
    },
    () => import('../apps/monitor/MonitorApp'),
  ),
  app(
    {
      id: 'terminal',
      title: 'Terminal',
      process: 'terminal',
      description: 'A shell for the simulated machine',
      group: 'System',
      size: [720, 440],
      pages: 3,
      startup: 3,
      multiple: true,
      desktop: true,
      dock: true,
      keywords: 'shell command console',
    },
    () => import('../apps/terminal/TerminalApp'),
  ),
  app(
    {
      id: 'files',
      title: 'Files',
      process: 'files',
      description: 'Browse the virtual disk and inspect its blocks',
      group: 'Everyday',
      size: [820, 520],
      pages: 3,
      startup: 4,
      desktop: true,
      dock: true,
      keywords: 'folder explorer manager',
    },
    () => import('../apps/files/FilesApp'),
  ),
  app(
    {
      id: 'editor',
      title: 'Text Editor',
      process: 'editor',
      description: 'Write files through real simulated system calls',
      group: 'Everyday',
      size: [680, 500],
      pages: 4,
      startup: 5,
      multiple: true,
      desktop: true,
      dock: true,
      keywords: 'write note document save',
    },
    () => import('../apps/editor/EditorApp'),
  ),
  app(
    {
      id: 'calculator',
      title: 'Calculator',
      process: 'calc',
      description: 'Arithmetic with parentheses and powers',
      group: 'Everyday',
      size: [340, 480],
      pages: 2,
      startup: 2,
      keywords: 'math',
    },
    () => import('../apps/calculator/CalculatorApp'),
  ),
  app(
    {
      id: 'exam',
      title: 'Exam Mode',
      process: 'exam',
      description: 'Generated problems with checked answers and hints',
      group: 'Learn',
      size: [900, 660],
      pages: 3,
      startup: 4,
      desktop: true,
      keywords: 'practice gate question quiz university',
    },
    () => import('../apps/exam/ExamApp'),
  ),
  app(
    {
      id: 'challenges',
      title: 'Challenges',
      process: 'challenges',
      description: 'Fourteen puzzles about tuning an operating system',
      group: 'Learn',
      size: [900, 620],
      pages: 3,
      startup: 4,
      keywords: 'puzzle game goal',
    },
    () => import('../apps/challenges/ChallengesApp'),
  ),
  app(
    {
      id: 'settings',
      title: 'Settings',
      process: 'settings',
      description: 'Appearance, machine configuration and your data',
      group: 'System',
      size: [800, 580],
      pages: 2,
      startup: 2,
      desktop: true,
      dock: true,
      keywords: 'theme wallpaper backup export reset ram quantum',
    },
    () => import('../apps/settings/SettingsApp'),
  ),
  ...(REPORT_FORM
    ? [
        app(
          {
            id: 'report',
            title: 'Report a Bug',
            process: 'report',
            description: 'Tell the maker about a problem or an idea',
            group: 'System',
            size: [620, 560],
            pages: 1,
            startup: 1,
            desktop: true,
            keywords: 'contact feedback issue help support problem idea',
          },
          () => import('../apps/report/ReportApp'),
        ),
      ]
    : []),
];

export const appById = (id: string): AppDef => {
  const a = APPS.find((x) => x.id === id);
  if (!a) throw new Error(`unknown app ${id}`);
  return a;
};

/** What a program does when it starts: load its pages, touch data, then wait for the user. */
export function startupProgram(a: AppDef, pageSize: number): Instr[] {
  const out: Instr[] = [];
  const slice = Math.max(1, Math.round(a.startup / a.pages));
  for (let p = 0; p < a.pages; p++)
    out.push({ op: 'MEM', addr: p * pageSize, write: p === a.pages - 1 }, { op: 'COMPUTE', ms: slice });
  out.push({ op: 'WAIT_INPUT' });
  return out;
}
