import type { KernelState } from '../core/types';

interface Invariant {
  name: string;
  check: (s: KernelState) => string[];
}

const live = (s: KernelState) =>
  [...s.threads.values()].filter((t) => t.state !== 'TERMINATED');

// the fuzz tests check these after every step
export const INVARIANTS: Invariant[] = [
  {
    name: 'Each CPU runs at most one thread, and no thread is on two CPUs',
    check: (s) => {
      const on = s.cpus.map((c) => c.tid).filter((t) => t !== null);
      return new Set(on).size === on.length
        ? []
        : [`threads on CPUs: ${on.join(', ')}`];
    },
  },
  {
    name: 'RUNNING threads are exactly those executing on a CPU',
    check: (s) => {
      const running = live(s)
        .filter((t) => t.state === 'RUNNING')
        .map((t) => t.tid)
        .sort();
      const onCpu = s.cpus
        .filter((c) => c.phase === 'run')
        .map((c) => c.tid!)
        .sort();
      return running.join() === onCpu.join()
        ? []
        : [`RUNNING {${running}} but CPUs run {${onCpu}}`];
    },
  },
  {
    name: 'The ready queue holds exactly the READY threads that are not being switched in',
    check: (s) => {
      const switching = new Set(
        s.cpus.filter((c) => c.phase === 'switch').map((c) => c.tid),
      );
      const ready = live(s)
        .filter((t) => t.state === 'READY' && !switching.has(t.tid))
        .map((t) => t.tid)
        .sort((a, b) => a - b);
      const queued = [...s.ready].sort((a, b) => a - b);
      return ready.join() === queued.join()
        ? []
        : [`READY {${ready}} but queue {${queued}}`];
    },
  },
  {
    name: 'WAITING threads have a wait reason, and no other thread does',
    check: (s) =>
      live(s)
        .filter(
          (t) =>
            (t.state === 'WAITING' || t.state === 'SUSPENDED_WAITING') !==
            (t.wait !== null),
        )
        .map(
          (t) =>
            `thread ${t.tid} is ${t.state} with wait=${t.wait?.reason ?? 'none'}`,
        ),
  },
  {
    name: 'No burst, waiting or blocked time is negative',
    check: (s) =>
      [...s.threads.values()]
        .filter(
          (t) =>
            (t.remaining ?? 0) < 0 ||
            t.burstTail < 0 ||
            t.readyTime < 0 ||
            t.blockedTime < 0 ||
            t.cpuTime < 0,
        )
        .map(
          (t) =>
            `thread ${t.tid}: remaining=${t.remaining} tail=${t.burstTail}`,
        ),
  },
  {
    name: 'CPU busy + idle + switching time equals elapsed time',
    check: (s) =>
      s.cpus
        .filter((c) => c.busy + c.idle + c.switching !== c.since)
        .map(
          (c) =>
            `CPU ${c.id}: ${c.busy}+${c.idle}+${c.switching} != ${c.since}`,
        ),
  },
  {
    name: 'A finished single-threaded process satisfies turnaround = cpu + ready + blocked + suspended',
    check: (s) =>
      [...s.processes.values()].flatMap((p) => {
        if (p.completedAt === null || p.threads.length !== 1 || !p.admitted)
          return [];
        const t = s.threads.get(p.threads[0])!;
        const sum = t.cpuTime + t.readyTime + t.blockedTime + t.suspendedTime;
        return sum === p.completedAt - p.arrival
          ? []
          : [`P${p.pid}: ${p.completedAt - p.arrival} != ${sum}`];
      }),
  },
  {
    name: 'Terminated processes own no threads, frames, locks or files',
    check: (s) =>
      [...s.processes.values()].flatMap((p) => {
        if (p.completedAt === null) return [];
        const bad: string[] = [];
        if (p.threads.some((t) => s.threads.get(t)?.state !== 'TERMINATED'))
          bad.push('live thread');
        if (s.memory.tables.has(p.pid)) bad.push('page table');
        if (s.memory.frames.some((f) => f.pid === p.pid && !f.busy))
          bad.push('frame');
        if (
          [...s.mutexes.values()].some(
            (m) => m.owner !== null && p.threads.includes(m.owner),
          )
        )
          bad.push('mutex');
        if (p.openFiles.length) bad.push('open file');
        return bad.map((b) => `P${p.pid} still has a ${b}`);
      }),
  },
  {
    name: 'Page tables and frames agree on who owns each frame',
    check: (s) => {
      const bad: string[] = [];
      for (const [pid, table] of s.memory.tables)
        table.forEach((e, page) => {
          if (!e.present) return;
          const f = s.memory.frames[e.frame!];
          if (f?.pid !== pid || f.page !== page)
            bad.push(
              `P${pid} page ${page} maps to frame ${e.frame}, owned by P${f?.pid} page ${f?.page}`,
            );
        });
      for (const f of s.memory.frames)
        if (
          f.pid !== null &&
          !f.busy &&
          s.memory.tables.get(f.pid)?.[f.page!]?.frame !== f.id
        )
          bad.push(`frame ${f.id} is not mapped by P${f.pid}`);
      return bad;
    },
  },
  {
    name: 'Every TLB entry matches a present page',
    check: (s) =>
      s.memory.tlb
        .filter((x) => s.memory.tables.get(x.pid)?.[x.page]?.frame !== x.frame)
        .map((x) => `stale entry P${x.pid} page ${x.page} → frame ${x.frame}`),
  },
  {
    name: 'The TLB never exceeds its capacity',
    check: (s) =>
      s.memory.tlb.length <= s.config.tlbEntries
        ? []
        : [`${s.memory.tlb.length} entries`],
  },
  {
    name: 'Backing-store slots in use never exceed capacity or repeat',
    check: (s) => {
      const used = [...s.memory.tables.values()].flatMap((t) =>
        t.map((e) => e.slot),
      );
      const all = [...used, ...s.memory.freeSlots];
      if (new Set(all).size !== all.length) return ['duplicate slot'];
      return all.length === s.memory.nextSlot &&
        s.memory.nextSlot <= s.config.swapSlots
        ? []
        : [`${all.length} slots tracked, ${s.memory.nextSlot} issued`];
    },
  },
  {
    name: 'Disk blocks are allocated exactly once and match the bitmap',
    check: (s) => {
      const owner = new Map<number, string>();
      const bad: string[] = [];
      for (const n of s.fs.inodes.values())
        for (const b of n.extent.indexBlock === null
          ? n.extent.blocks
          : [n.extent.indexBlock, ...n.extent.blocks]) {
          if (owner.has(b))
            bad.push(`block ${b} belongs to ${owner.get(b)} and ${n.name}`);
          owner.set(b, n.name);
        }
      s.fs.bitmap.forEach((used, b) => {
        if (used !== owner.has(b)) bad.push(`bitmap wrong for block ${b}`);
      });
      return bad;
    },
  },
  {
    name: 'Each mutex waiter is blocked on that mutex, and only an owned mutex has waiters',
    check: (s) =>
      [...s.mutexes.values()].flatMap((m) => {
        const bad: string[] = [];
        if (m.owner === null && m.waiters.length)
          bad.push(`${m.name} is free but has waiters`);
        if (m.owner !== null && s.threads.get(m.owner)?.state === 'TERMINATED')
          bad.push(`${m.name} is owned by a dead thread`);
        for (const w of m.waiters)
          if (s.threads.get(w)?.wait?.target !== m.name)
            bad.push(`thread ${w} queues for ${m.name} without waiting on it`);
        return bad;
      }),
  },
  {
    name: 'Semaphore values are non-negative, and nobody waits on a positive one',
    check: (s) =>
      [...s.semaphores.values()]
        .filter((x) => x.value < 0 || (x.value > 0 && x.waiters.length))
        .map((x) => `${x.name}=${x.value} with ${x.waiters.length} waiting`),
  },
  {
    name: 'Channel buffers stay within capacity',
    check: (s) =>
      [...s.channels.values()]
        .filter((c) => c.buffer.length > c.capacity)
        .map((c) => `${c.name}: ${c.buffer.length}/${c.capacity}`),
  },
  {
    name: 'The next event is never in the past',
    check: (s) => {
      let min = Infinity;
      for (const e of s.queue.pending.values()) min = Math.min(min, e.time);
      return min >= s.now ? [] : [`event at ${min}, now ${s.now}`];
    },
  },
];

export interface InvariantReport {
  name: string;
  violations: string[];
}

export function checkInvariants(s: KernelState): InvariantReport[] {
  return INVARIANTS.map((i) => ({ name: i.name, violations: i.check(s) }));
}

export function assertInvariants(s: KernelState): void {
  const bad = checkInvariants(s).filter((r) => r.violations.length);
  if (bad.length)
    throw new Error(
      `t=${s.now} step=${s.step}\n${bad.map((b) => `${b.name}: ${b.violations.join('; ')}`).join('\n')}`,
    );
}
