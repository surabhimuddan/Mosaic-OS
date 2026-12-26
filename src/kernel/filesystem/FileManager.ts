import { plural } from '../core/text';
import type { Kernel } from '../core/Kernel';
import type { CommandResult, FsOp } from '../core/Commands';
import type { Pid, Thread } from '../core/types';
import { sequentialAccessBlocks } from './BlockAllocator';
import { VirtualFileSystem, normalizePath } from './VirtualFileSystem';

interface FileResult {
  message: string;
  action: string;
  // disk blocks the caller has to wait for
  blocks: number[];
}

export class FileManager {
  constructor(private readonly k: Kernel) {}

  get vfs(): VirtualFileSystem {
    return new VirtualFileSystem(this.k.s.fs);
  }

  cylinderOf(block: number): number {
    const { cylinders, fsBlocks } = this.k.s.config;
    return Math.floor((block / fsBlocks) * Math.floor(cylinders * 0.6));
  }

  open(t: Thread, path: string, create: boolean): { message: string } {
    const p = this.k.proc(t.pid);
    const abs = normalizePath(path);
    try {
      const node =
        this.vfs.lookup(abs) ??
        (create
          ? this.vfs.create(
              abs,
              'file',
              this.k.s.now,
              this.k.s.config.fileAllocation,
            )
          : this.vfs.getFile(abs));
      if (node.type !== 'file') this.vfs.getFile(abs);
      const fd = p.nextFd++;
      p.openFiles.push({ fd, inode: node.id, path: abs });
      t.regs.fd = fd;
      this.k.emit(
        'FILE_OPENED',
        `${this.k.procs.label(t.pid)} opened ${abs} as fd ${fd}`,
        {
          pid: t.pid,
          tid: t.tid,
          resource: abs,
          data: { fd, inode: node.id },
        },
      );
      return { message: String(fd) };
    } catch (e) {
      t.regs.fd = -1;
      return { message: `-1 (${(e as Error).message})` };
    }
  }

  private current(t: Thread) {
    return this.k.proc(t.pid).openFiles.find((f) => f.fd === t.regs.fd);
  }

  read(t: Thread): FileResult {
    const f = this.current(t);
    const node = f && this.k.s.fs.inodes.get(f.inode);
    if (!node)
      return {
        message: '-1 (bad file descriptor)',
        action: 'reject the call',
        blocks: [],
      };
    t.regs.data = node.content;
    this.k.emit(
      'FILE_READ',
      `${this.k.procs.label(t.pid)} reads ${f.path}: ${node.size} bytes in ${plural(node.extent.blocks.length, 'block')}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: f.path,
        data: { blocks: node.extent.blocks },
      },
    );
    return {
      message: String(node.size),
      action: `read ${f.path}`,
      blocks: sequentialAccessBlocks(node.extent),
    };
  }

  write(t: Thread, content: string): FileResult {
    const f = this.current(t);
    if (!f)
      return {
        message: '-1 (bad file descriptor)',
        action: 'reject the call',
        blocks: [],
      };
    try {
      const node = this.vfs.write(
        f.inode,
        content,
        this.k.s.now,
        this.k.s.config.fileAllocation,
      );
      this.k.emit(
        'FILE_WRITTEN',
        `${this.k.procs.label(t.pid)} wrote ${node.size} bytes to ${f.path} in ${plural(node.extent.blocks.length, 'block')}, ${node.strategy} allocation`,
        {
          pid: t.pid,
          tid: t.tid,
          resource: f.path,
          data: {
            size: node.size,
            blocks: node.extent.blocks,
            indexBlock: node.extent.indexBlock,
            strategy: node.strategy,
          },
        },
      );
      return {
        message: String(node.size),
        action: `write ${f.path}`,
        blocks: sequentialAccessBlocks(node.extent),
      };
    } catch (e) {
      this.k.emit(
        'SYSTEM_ERROR',
        `write to ${f.path} failed: ${(e as Error).message}`,
        {
          pid: t.pid,
          tid: t.tid,
        },
      );
      return {
        message: `-1 (${(e as Error).message})`,
        action: `write ${f.path}`,
        blocks: [],
      };
    }
  }

  close(t: Thread): boolean {
    const p = this.k.proc(t.pid);
    const f = this.current(t);
    if (!f) return false;
    p.openFiles = p.openFiles.filter((x) => x !== f);
    this.k.emit(
      'FILE_CLOSED',
      `${this.k.procs.label(t.pid)} closed ${f.path}`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: f.path,
      },
    );
    return true;
  }

  // takes effect right away like a page cache, the disk writes are queued
  // behind it
  command(pid: Pid, op: FsOp): CommandResult {
    const { s } = this.k;
    const v = this.vfs;
    const strategy = s.config.fileAllocation;
    const done = (
      call: string,
      args: string,
      message: string,
      blocks: number[] = [],
      write = true,
    ): CommandResult => {
      s.counters.syscalls++;
      this.k.emit(
        'SYSTEM_CALL',
        `${this.k.procs.label(pid)}: ${call}(${args}) = 0`,
        {
          pid,
          resource: call,
          data: {
            call,
            args,
            action: message,
            ret: '0',
            path: 'user → kernel → user',
          },
        },
      );
      this.k.emit(
        op.kind === 'write'
          ? 'FILE_WRITTEN'
          : op.kind === 'read'
            ? 'FILE_READ'
            : 'FILE_SYSTEM',
        message,
        { pid, resource: args, data: { op: op.kind, blocks } },
      );
      if (blocks.length)
        this.k.io.flushBlocks(
          pid,
          blocks.map((b) => this.cylinderOf(b)),
          write,
          `${op.kind} ${args}`,
        );
      return { ok: true };
    };
    switch (op.kind) {
      case 'mkdir':
        v.create(op.path, 'dir', s.now, strategy);
        return done('mkdir', op.path, `Directory ${op.path} created`);
      case 'touch':
        if (!v.lookup(op.path)) v.create(op.path, 'file', s.now, strategy);
        return done('open', op.path, `File ${op.path} exists`);
      case 'write': {
        const existing = v.lookup(op.path);
        const node = existing ?? v.create(op.path, 'file', s.now, strategy);
        try {
          v.write(node.id, op.content, s.now, strategy);
        } catch (e) {
          if (!existing) v.remove(op.path);
          throw e;
        }
        return done(
          'write',
          op.path,
          `${node.size} bytes written to ${op.path} in ${plural(node.extent.blocks.length, 'block')}`,
          sequentialAccessBlocks(node.extent),
        );
      }
      case 'read': {
        const node = v.getFile(op.path);
        return {
          ...done(
            'read',
            op.path,
            `${op.path} read (${plural(node.size, 'byte')})`,
            sequentialAccessBlocks(node.extent),
            false,
          ),
          value: node.content,
        } as CommandResult;
      }
      case 'remove': {
        const node = v.get(op.path);
        const freed = v.remove(op.path, op.recursive);
        for (const p of s.processes.values())
          p.openFiles = p.openFiles.filter(
            (f) => f.inode !== node.id && s.fs.inodes.has(f.inode),
          );
        return done(
          'unlink',
          op.path,
          `${op.path} removed, ${plural(freed, 'block')} freed`,
        );
      }
      case 'rename':
        v.rename(op.from, op.to, s.now);
        return done(
          'rename',
          `${op.from}, ${op.to}`,
          `${op.from} renamed to ${op.to}`,
        );
      case 'chmod':
        v.get(op.path).writable = op.writable;
        s.fs.version++;
        return done(
          'chmod',
          op.path,
          `${op.path} is now ${op.writable ? 'writable' : 'read-only'}`,
        );
    }
  }
}
