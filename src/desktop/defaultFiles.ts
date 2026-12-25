import type { FsImage } from '../kernel/filesystem/VirtualFileSystem';

/** The disk of a fresh installation. */
export const DEFAULT_FILES: FsImage = {
  dirs: ['/home', '/home/notes', '/home/examples', '/etc', '/tmp'],
  files: [
    {
      path: '/home/welcome.txt',
      content:
        "Welcome to MOSAIC OS.\n\nThis file lives on a simulated disk. When you save it, the editor's process\nopens it, writes blocks and closes it, and you can follow every step.\n\nTry this:\n  1. Press X-Ray in the taskbar.\n  2. Change a word here and press Ctrl+S.\n  3. Watch the system call, the disk head and the interrupt.\n",
    },
    {
      path: '/home/notes/states.txt',
      content:
        'NEW -> READY -> RUNNING -> TERMINATED\nRUNNING -> WAITING when it needs I/O\nWAITING -> READY, never straight to RUNNING\n',
    },
    {
      path: '/home/notes/formulas.txt',
      content:
        'turnaround = completion - arrival\nwaiting    = turnaround - burst\nresponse   = first dispatch - arrival\nphysical   = frame * page size + offset\nEAT        = h(t + m) + (1 - h)(t + 2m)\n',
    },
    { path: '/home/examples/references.txt', content: '7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1\n' },
    { path: '/home/examples/belady.txt', content: '1 2 3 4 1 2 5 1 2 3 4 5\n' },
    { path: '/etc/motd', content: 'See what happens beneath the desktop.\n' },
  ],
};
