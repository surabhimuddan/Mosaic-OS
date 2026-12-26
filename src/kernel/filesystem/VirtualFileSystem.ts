import { MAX_PATH } from '../core/Commands';
import type { FileAllocationId } from '../core/SystemConfig';
import { markExtent, planAllocation, type Extent } from './BlockAllocator';

export interface Inode {
  id: number;
  type: 'file' | 'dir';
  name: string;
  parent: number;
  size: number;
  createdAt: number;
  modifiedAt: number;
  /** Simplified permissions: owner read and write only. */
  readable: boolean;
  writable: boolean;
  extent: Extent;
  strategy: FileAllocationId;
  /** File contents. The block list models where these bytes would live on disk. */
  content: string;
  /** Directory entries: name to inode id. */
  entries: Record<string, number>;
}

export interface FsState {
  blockSize: number;
  bitmap: boolean[];
  inodes: Map<number, Inode>;
  root: number;
  nextInode: number;
  /** Bumped by every mutation, so the host knows when to persist. */
  version: number;
}

export class FsError extends Error {
  constructor(
    readonly code: 'ENOENT' | 'EEXIST' | 'ENOTDIR' | 'EISDIR' | 'ENOTEMPTY' | 'ENOSPC' | 'EACCES' | 'EINVAL',
    message: string,
  ) {
    super(message);
  }
}

const MAX_FILE_BYTES = 256 * 1024;
const encoder = new TextEncoder();
/** Files and directories are limited separately; stored images and backups have the same limits. */
export const MAX_NODES = 500;
/** `__proto__` cannot be an ordinary key of a plain object, so it cannot be a directory entry. */
const validName = (name: string) => /^[^/\0]{1,64}$/.test(name) && name !== '__proto__';

export function createFs(blocks: number, blockSize: number): FsState {
  const root: Inode = {
    id: 1,
    type: 'dir',
    name: '',
    parent: 1,
    size: 0,
    createdAt: 0,
    modifiedAt: 0,
    readable: true,
    writable: true,
    extent: { blocks: [], indexBlock: null },
    strategy: 'contiguous',
    content: '',
    entries: {},
  };
  return {
    blockSize,
    bitmap: Array.from({ length: blocks }, () => false),
    inodes: new Map([[1, root]]),
    root: 1,
    nextInode: 2,
    version: 0,
  };
}

/** Resolve `path` against `cwd` into a clean absolute path. */
export function normalizePath(path: string, cwd = '/'): string {
  const out: string[] = [];
  for (const part of (path.startsWith('/') ? path : `${cwd}/${path}`).split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `/${out.join('/')}`;
}

export const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);
export const dirName = (p: string) => p.slice(0, p.lastIndexOf('/')) || '/';

/** Directory tree over a block-mapped virtual disk. Directory entries are not charged blocks. */
export class VirtualFileSystem {
  constructor(
    private readonly fs: FsState,
    /** Mounting an image ignores permissions, as an installer does. */
    private readonly superuser = false,
  ) {}

  private needWritable(n: Inode): void {
    if (!n.writable && !this.superuser)
      throw new FsError('EACCES', `${n.id === this.fs.root ? '/' : n.name} is read-only`);
  }

  private checkPath(path: string): void {
    if (path.length > MAX_PATH) throw new FsError('EINVAL', `a path may have at most ${MAX_PATH} characters`);
  }

  lookup(path: string): Inode | null {
    let node = this.fs.inodes.get(this.fs.root)!;
    for (const part of normalizePath(path).split('/').filter(Boolean)) {
      if (node.type !== 'dir' || !Object.hasOwn(node.entries, part)) return null;
      node = this.fs.inodes.get(node.entries[part])!;
    }
    return node;
  }

  get(path: string): Inode {
    const n = this.lookup(path);
    if (!n) throw new FsError('ENOENT', `${normalizePath(path)}: no such file or directory`);
    return n;
  }

  getDir(path: string): Inode {
    const n = this.get(path);
    if (n.type !== 'dir') throw new FsError('ENOTDIR', `${normalizePath(path)} is not a directory`);
    return n;
  }

  getFile(path: string): Inode {
    const n = this.get(path);
    if (n.type !== 'file') throw new FsError('EISDIR', `${normalizePath(path)} is a directory`);
    return n;
  }

  pathOf(id: number): string {
    const parts: string[] = [];
    for (let n = this.fs.inodes.get(id); n && n.id !== this.fs.root; n = this.fs.inodes.get(n.parent))
      parts.unshift(n.name);
    return `/${parts.join('/')}`;
  }

  list(path: string): Inode[] {
    return Object.values(this.getDir(path).entries)
      .map((id) => this.fs.inodes.get(id)!)
      .sort((a, b) => (a.type === b.type ? (a.name < b.name ? -1 : 1) : a.type === 'dir' ? -1 : 1));
  }

  create(path: string, type: 'file' | 'dir', now: number, strategy: FileAllocationId): Inode {
    const abs = normalizePath(path);
    const name = baseName(abs);
    if (!validName(name)) throw new FsError('EINVAL', `"${name}" is not a valid name`);
    this.checkPath(abs);
    const parent = this.getDir(dirName(abs));
    if (Object.hasOwn(parent.entries, name)) throw new FsError('EEXIST', `${abs} already exists`);
    this.needWritable(parent);
    let same = 0;
    for (const n of this.fs.inodes.values()) if (n.type === type && n.id !== this.fs.root) same++;
    if (same >= MAX_NODES)
      throw new FsError(
        'ENOSPC',
        `the disk already has ${MAX_NODES} ${type === 'dir' ? 'directories' : 'files'}, the most it can hold`,
      );
    const node: Inode = {
      id: this.fs.nextInode++,
      type,
      name,
      parent: parent.id,
      size: 0,
      createdAt: now,
      modifiedAt: now,
      readable: true,
      writable: true,
      extent: { blocks: [], indexBlock: null },
      strategy,
      content: '',
      entries: {},
    };
    this.fs.inodes.set(node.id, node);
    parent.entries[name] = node.id;
    parent.modifiedAt = now;
    this.fs.version++;
    return node;
  }

  /** Replace a file's contents. Atomic: when the new contents do not fit, the old file is untouched. */
  write(id: number, content: string, now: number, strategy: FileAllocationId): Inode {
    const node = this.fs.inodes.get(id);
    if (!node) throw new FsError('ENOENT', 'the file was deleted');
    if (node.type !== 'file') throw new FsError('EISDIR', `${node.name} is a directory`);
    this.needWritable(node);
    const size = encoder.encode(content).length;
    if (size > MAX_FILE_BYTES) throw new FsError('ENOSPC', `files are limited to ${MAX_FILE_BYTES} bytes`);
    const count = Math.ceil(size / this.fs.blockSize);
    if (count !== node.extent.blocks.length || strategy !== node.strategy) {
      const trial = [...this.fs.bitmap];
      markExtent(trial, node.extent, false);
      const plan = planAllocation(trial, count, strategy);
      if (!plan.ok) throw new FsError('ENOSPC', plan.reason);
      markExtent(trial, plan.extent, true);
      this.fs.bitmap = trial;
      node.extent = plan.extent;
      node.strategy = strategy;
    }
    node.content = content;
    node.size = size;
    node.modifiedAt = now;
    this.fs.version++;
    return node;
  }

  remove(path: string, recursive = false): number {
    const node = this.get(path);
    if (node.id === this.fs.root) throw new FsError('EINVAL', 'the root directory cannot be removed');
    const children = Object.values(node.entries);
    if (children.length && !recursive) throw new FsError('ENOTEMPTY', `${normalizePath(path)} is not empty`);
    // All or nothing: a protected file deep inside keeps its whole folder.
    const check = (n: Inode) => {
      this.needWritable(n);
      for (const id of Object.values(n.entries)) check(this.fs.inodes.get(id)!);
    };
    this.needWritable(this.fs.inodes.get(node.parent)!);
    check(node);
    let freed = 0;
    const drop = (id: number) => {
      const n = this.fs.inodes.get(id)!;
      Object.values(n.entries).forEach(drop);
      freed += n.extent.blocks.length + (n.extent.indexBlock === null ? 0 : 1);
      markExtent(this.fs.bitmap, n.extent, false);
      this.fs.inodes.delete(id);
    };
    delete this.fs.inodes.get(node.parent)!.entries[node.name];
    drop(node.id);
    this.fs.version++;
    return freed;
  }

  rename(from: string, to: string, now: number): Inode {
    const node = this.get(from);
    const target = normalizePath(to);
    const name = baseName(target);
    if (node.id === this.fs.root) throw new FsError('EINVAL', 'the root directory cannot be renamed');
    if (!validName(name)) throw new FsError('EINVAL', `"${name}" is not a valid name`);
    const deepest = (n: Inode): number =>
      Math.max(
        0,
        ...Object.entries(n.entries).map(([e, id]) => 1 + e.length + deepest(this.fs.inodes.get(id)!)),
      );
    this.checkPath(target.padEnd(target.length + deepest(node)));
    const parent = this.getDir(dirName(target));
    if (Object.hasOwn(parent.entries, name)) throw new FsError('EEXIST', `${target} already exists`);
    for (let p: Inode = parent; ; p = this.fs.inodes.get(p.parent)!) {
      if (p.id === node.id) throw new FsError('EINVAL', 'a directory cannot be moved into itself');
      if (p.id === this.fs.root) break;
    }
    this.needWritable(parent);
    this.needWritable(this.fs.inodes.get(node.parent)!);
    delete this.fs.inodes.get(node.parent)!.entries[node.name];
    node.name = name;
    node.parent = parent.id;
    node.modifiedAt = now;
    parent.entries[name] = node.id;
    this.fs.version++;
    return node;
  }

  usedBlocks(): number {
    return this.fs.bitmap.filter(Boolean).length;
  }
}

/** A portable image: paths and contents, no blocks. Restoring re-runs allocation, so an import cannot corrupt the bitmap. */
export interface FsImage {
  dirs: string[];
  files: { path: string; content: string }[];
  /** Paths that may not be written to. */
  readonly?: string[];
}

export function exportImage(fs: FsState): FsImage {
  const v = new VirtualFileSystem(fs);
  const image: FsImage = { dirs: [], files: [] };
  const readonly: string[] = [];
  const walk = (path: string) => {
    for (const n of v.list(path)) {
      const p = path === '/' ? `/${n.name}` : `${path}/${n.name}`;
      if (!n.writable) readonly.push(p);
      if (n.type === 'dir') {
        image.dirs.push(p);
        walk(p);
      } else image.files.push({ path: p, content: n.content });
    }
  };
  walk('/');
  return readonly.length ? { ...image, readonly } : image;
}

/** Returns what could not be restored, one message per path. */
export function importImage(fs: FsState, image: FsImage, preferred: FileAllocationId): string[] {
  const v = new VirtualFileSystem(fs, true);
  // Index blocks take extra space, so a nearly full disk may only fit again without them.
  const needed = image.files.reduce((sum, f) => {
    const blocks = Math.ceil(encoder.encode(f.content).length / fs.blockSize);
    return sum + blocks + (preferred === 'indexed' && blocks ? 1 : 0);
  }, 0);
  const strategy = needed > fs.bitmap.length - v.usedBlocks() ? 'linked' : preferred;
  const errors: string[] = [];
  const attempt = (path: string, fn: () => void) => {
    try {
      fn();
    } catch (e) {
      errors.push(`${path}: ${(e as Error).message}`);
    }
  };
  for (const d of image.dirs) if (!v.lookup(d)) attempt(d, () => v.create(d, 'dir', 0, strategy));
  for (const f of image.files)
    attempt(f.path, () => {
      const node = v.lookup(f.path) ?? v.create(f.path, 'file', 0, strategy);
      v.write(node.id, f.content, 0, strategy);
    });
  for (const p of image.readonly ?? []) {
    const n = v.lookup(p);
    if (n) n.writable = false;
  }
  return errors;
}
