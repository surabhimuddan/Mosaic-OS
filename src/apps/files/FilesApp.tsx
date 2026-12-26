import {
  CornerLeftUp,
  FilePlus,
  FolderPlus,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { PixelIcon } from '../../desktop/PixelIcon';
import { openApp } from '../../desktop/controller';
import type { AppProps } from '../../desktop/registry';
import type { FsOp } from '../../kernel/core/Commands';
import { baseName, dirName } from '../../kernel/filesystem/VirtualFileSystem';
import { command, useKernel, useView } from '../../stores/kernel';
import { confirm, notify } from '../../stores/ui';
import { Button, DataTable, IconButton, Panel } from '../../ui/controls';
import { plural } from '../../ui/format';
import type { FsNode } from '../../workers/protocol';

const join = (dir: string, name: string) =>
  dir === '/' ? `/${name}` : `${dir}/${name}`;

export default function FilesApp({ pid, act, params }: AppProps) {
  const nodes = useKernel((s) => s.fs);
  const view = useView();
  const [cwd, setCwd] = useState(params.path ?? '/home');
  const [selected, setSelected] = useState<string | null>(null);
  // the selection can change while the form is open, so remember the file
  const [naming, setNaming] = useState<{
    op: 'mkdir' | 'touch' | 'rename';
    value: string;
    from: string;
  } | null>(null);
  const here = nodes.some((n) => n.path === cwd && n.type === 'dir')
    ? cwd
    : '/';
  const items = useMemo(
    () =>
      nodes
        .filter((n) => n.parent === here && n.path !== '/')
        .sort((a, b) =>
          a.type === b.type
            ? a.name < b.name
              ? -1
              : 1
            : a.type === 'dir'
              ? -1
              : 1,
        ),
    [nodes, here],
  );
  const node = nodes.find((n) => n.path === selected && n.parent === here);
  const parent = nodes.find((n) => n.path === here)?.parent;

  const run = async (op: FsOp, label: string) => {
    if (pid === null) return;
    act(label, [{ op: 'COMPUTE', ms: 1 }]);
    const r = await command({ type: 'fs', pid, op });
    if (!r.ok) notify('File system error', r.error, 'bad');
    return r.ok;
  };
  const go = (path: string) => {
    act(`list ${path}`, [{ op: 'COMPUTE', ms: 1 }]);
    setCwd(path);
    setSelected(null);
    setNaming(null);
  };
  const open = (n: FsNode) =>
    n.type === 'dir' ? go(n.path) : openApp('editor', { path: n.path });
  const submitName = async () => {
    if (!naming) return;
    const name = naming.value.trim();
    if (name.includes('/') || name === '.' || name === '..')
      return notify(
        'This name cannot be used',
        'A name may not contain a slash, or be only dots.',
        'warn',
      );
    const { op, from } = naming;
    const target =
      op === 'rename' ? join(dirName(from), name) : join(from, name);
    if (target !== from && nodes.some((n) => n.path === target))
      return notify('This name is taken', `${target} already exists.`, 'warn');
    const ok =
      op === 'rename'
        ? target === from ||
          (await run({ kind: 'rename', from, to: target }, 'rename'))
        : await run(
            { kind: op, path: target },
            op === 'mkdir' ? 'create folder' : 'create file',
          );
    if (ok) {
      setSelected(target);
      setNaming(null);
    }
  };
  const crumbs = here === '/' ? [''] : here.split('/');

  return (
    <div className="app">
      <div className="toolbar bar">
        <IconButton
          label="Up one folder"
          disabled={here === '/'}
          onClick={() => go(parent || '/')}
        >
          <CornerLeftUp size={16} />
        </IconButton>
        <nav className="crumbs grow" aria-label="Path">
          {crumbs.map((c, i) => (
            <button
              key={i}
              type="button"
              onClick={() => go(crumbs.slice(0, i + 1).join('/') || '/')}
            >
              {c || 'disk'}
            </button>
          ))}
        </nav>
        <Button
          onClick={() =>
            setNaming({ op: 'touch', value: 'untitled.txt', from: here })
          }
        >
          <FilePlus size={15} /> New file
        </Button>
        <Button
          onClick={() =>
            setNaming({ op: 'mkdir', value: 'folder', from: here })
          }
        >
          <FolderPlus size={15} /> New folder
        </Button>
      </div>
      <div className="page">
        {naming && (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void submitName();
            }}
          >
            <label className="row grow">
              <span className="muted">
                {naming.op === 'rename'
                  ? `New name for ${baseName(naming.from)}`
                  : naming.op === 'mkdir'
                    ? 'Folder name'
                    : 'File name'}
              </span>
              <input
                className="input"
                style={{ width: 220 }}
                autoFocus
                value={naming.value}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setNaming({ ...naming, value: e.target.value })
                }
                onKeyDown={(e) => e.key === 'Escape' && setNaming(null)}
              />
            </label>
            <Button
              kind="primary"
              type="submit"
              disabled={!naming.value.trim()}
            >
              {naming.op === 'rename' ? 'Rename' : 'Create'}
            </Button>
            <Button onClick={() => setNaming(null)}>Cancel</Button>
          </form>
        )}
        <div
          className="file-grid"
          role="group"
          aria-label={`Contents of ${here}`}
        >
          {items.map((n) => (
            <button
              key={n.id}
              type="button"
              className={`file ${selected === n.path ? 'on' : ''}`}
              aria-pressed={selected === n.path}
              onClick={(e) => (e.detail === 0 ? open(n) : setSelected(n.path))}
              onDoubleClick={() => open(n)}
            >
              <PixelIcon name={n.type === 'dir' ? 'files' : 'file'} size={36} />
              <span>{n.name}</span>
            </button>
          ))}
          {!items.length && <p className="muted">This folder is empty.</p>}
        </div>
        {node && (
          <Panel
            title={node.name}
            actions={
              <>
                <Button small kind="primary" onClick={() => open(node)}>
                  Open
                </Button>
                <Button
                  small
                  onClick={() =>
                    setNaming({
                      op: 'rename',
                      value: node.name,
                      from: node.path,
                    })
                  }
                >
                  <Pencil size={13} /> Rename
                </Button>
                <Button
                  small
                  kind="danger"
                  onClick={() =>
                    confirm({
                      title: `Delete ${node.name}?`,
                      body:
                        node.type === 'dir'
                          ? 'The folder and everything in it will be removed from the virtual disk.'
                          : 'The file will be removed from the virtual disk. There is no recycle bin.',
                      confirm: 'Delete',
                      danger: true,
                      onConfirm: () =>
                        void run(
                          { kind: 'remove', path: node.path, recursive: true },
                          'delete',
                        ),
                    })
                  }
                >
                  <Trash2 size={13} /> Delete
                </Button>
              </>
            }
          >
            <dl className="pairs">
              <dt>Inode</dt>
              <dd className="mono">{node.id}</dd>
              <dt>Size</dt>
              <dd className="mono">
                {plural(node.size, 'byte')} in{' '}
                {plural(node.blocks.length, 'block')}
              </dd>
              <dt>Created, modified</dt>
              <dd className="mono">
                {node.createdAt} ms, {node.modifiedAt} ms
              </dd>
              {node.type === 'file' && (
                <>
                  <dt>Allocation</dt>
                  <dd>
                    {node.strategy}
                    {node.indexBlock !== null &&
                      `, index block ${node.indexBlock}`}
                  </dd>
                  <dt>Blocks</dt>
                  <dd className="mono">
                    {node.blocks.join(
                      node.strategy === 'linked' ? ' → ' : ', ',
                    ) || 'none: the file is empty'}
                  </dd>
                  <dt>Permissions</dt>
                  <dd>
                    <Button
                      small
                      onClick={() =>
                        void run(
                          {
                            kind: 'chmod',
                            path: node.path,
                            writable: !node.writable,
                          },
                          'change permissions',
                        )
                      }
                    >
                      {node.writable
                        ? 'Read and write. Make read-only'
                        : 'Read-only. Allow writing'}
                    </Button>
                  </dd>
                </>
              )}
            </dl>
          </Panel>
        )}
        {view && (
          <BlockMap
            nodes={nodes}
            total={view.fs.totalBlocks}
            selected={node}
            onPick={(n) => {
              setCwd(n.parent);
              setSelected(n.path);
              setNaming(null);
            }}
          />
        )}
      </div>
    </div>
  );
}

function BlockMap({
  nodes,
  total,
  selected,
  onPick,
}: {
  nodes: FsNode[];
  total: number;
  selected?: FsNode;
  onPick: (n: FsNode) => void;
}) {
  const owner = new Map<number, { n: FsNode; index: boolean }>();
  for (const n of nodes) {
    n.blocks.forEach((b) => owner.set(b, { n, index: false }));
    if (n.indexBlock !== null) owner.set(n.indexBlock, { n, index: true });
  }
  return (
    <Panel title={`Disk blocks: ${owner.size} of ${total} in use`}>
      <div
        className="block-map"
        role="img"
        aria-label={`${owner.size} of ${total} blocks used`}
      >
        {Array.from({ length: total }, (_, b) => {
          const o = owner.get(b);
          return (
            <i
              key={b}
              className={`${o ? 'used' : ''} ${o?.index ? 'index' : ''} ${o && o.n.id === selected?.id ? 'on' : ''}`}
              title={
                o
                  ? `Block ${b}: ${o.n.path}${o.index ? ' (index block)' : ''}`
                  : `Block ${b}: free`
              }
              onClick={() => o && onPick(o.n)}
            />
          );
        })}
      </div>
      <DataTable
        caption="Files and their blocks"
        columns={[
          { key: 'f', label: 'File', cell: (n: FsNode) => n.path },
          { key: 's', label: 'Bytes', num: true, cell: (n) => n.size },
          { key: 'a', label: 'Allocation', cell: (n) => n.strategy },
          {
            key: 'b',
            label: 'Blocks',
            cell: (n) => (
              <span className="mono small">
                {[
                  ...(n.indexBlock !== null ? [`index ${n.indexBlock}`] : []),
                  ...n.blocks,
                ].join(', ') || '–'}
              </span>
            ),
          },
        ]}
        rows={nodes.filter((n) => n.type === 'file')}
        rowKey={(n) => n.id}
        selected={selected?.id}
        onSelect={onPick}
      />
    </Panel>
  );
}
