import { useMemo, useState } from 'react';
import {
  FILE_ALLOCATIONS,
  type FileAllocationId,
} from '../../kernel/core/SystemConfig';
import {
  accessCost,
  labFreeSpace,
  runFileOps,
  type FileOp,
} from '../../kernel/filesystem/AllocationLab';
import { Hint } from '../../ui/Hint';
import {
  Button,
  DataTable,
  NumberField,
  Panel,
  Segmented,
  Stats,
  TextField,
} from '../../ui/controls';
import { hue, pct } from '../../ui/format';

const BLOCKS = 48;
const START: FileOp[] = [
  { type: 'create', name: 'notes', blocks: 6 },
  { type: 'create', name: 'photo', blocks: 10 },
  { type: 'create', name: 'log', blocks: 5 },
  { type: 'create', name: 'song', blocks: 9 },
  { type: 'delete', name: 'notes' },
  { type: 'delete', name: 'log' },
];
const NAMES: Record<FileAllocationId, string> = {
  contiguous: 'Contiguous',
  linked: 'Linked',
  indexed: 'Indexed',
};

export function FileAllocationLab() {
  const [ops, setOps] = useState<FileOp[]>(START);
  const [strategy, setStrategy] = useState<FileAllocationId>('contiguous');
  const [name, setName] = useState('video');
  const [blocks, setBlocks] = useState(14);
  const [logical, setLogical] = useState(4);
  const runs = useMemo(
    () =>
      Object.fromEntries(
        FILE_ALLOCATIONS.map((s) => [s, runFileOps(ops, s, BLOCKS)]),
      ) as Record<FileAllocationId, ReturnType<typeof runFileOps>>,
    [ops],
  );
  const st = runs[strategy];
  // colour by creation order, so a file looks the same under every strategy
  const order = ops.filter((o) => o.type === 'create').map((o) => o.name);
  const color = (n: string) => hue(order.indexOf(n));
  const owner = new Map(
    st.files.flatMap((f) => [
      ...f.extent.blocks.map((b, i) => [b, { name: f.name, i }] as const),
      ...(f.extent.indexBlock === null
        ? []
        : [[f.extent.indexBlock, { name: f.name, i: -1 }] as const]),
    ]),
  );
  const free = labFreeSpace(st);
  return (
    <>
      <div className="toolbar">
        <Segmented
          label="Allocation"
          value={strategy}
          onChange={setStrategy}
          options={FILE_ALLOCATIONS.map((value) => ({
            value,
            label: NAMES[value],
          }))}
        />
        <TextField
          label="New file"
          value={name}
          onChange={(v) => setName(v.slice(0, 12))}
        />
        <NumberField
          label="Blocks"
          value={blocks}
          min={1}
          max={BLOCKS}
          onChange={setBlocks}
        />
        <Button
          kind="primary"
          disabled={!name.trim()}
          onClick={() =>
            setOps([...ops, { type: 'create', name: name.trim(), blocks }])
          }
        >
          Create
        </Button>
        <Button disabled={!ops.length} onClick={() => setOps(ops.slice(0, -1))}>
          Undo
        </Button>
        <Button onClick={() => setOps([])}>Clear disk</Button>
      </div>
      <Panel title={`Disk of ${BLOCKS} blocks`}>
        <div
          className="blocks"
          role="img"
          aria-label={
            st.files
              .map((f) => `${f.name}: ${f.extent.blocks.join(' ')}`)
              .join('; ') || 'Empty disk'
          }
        >
          {Array.from({ length: BLOCKS }, (_, b) => {
            const o = owner.get(b);
            return (
              <span
                key={b}
                className={o ? (o.i < 0 ? 'index' : 'used') : ''}
                style={{ ['--cell' as string]: o && color(o.name) }}
                title={
                  o
                    ? `Block ${b}: ${o.name}, ${o.i < 0 ? 'index block' : `part ${o.i}`}`
                    : `Block ${b}: free`
                }
              >
                <small>{b}</small>
                {o ? (o.i < 0 ? 'idx' : `${o.name.slice(0, 1)}${o.i}`) : ''}
              </span>
            );
          })}
        </div>
        {st.log.at(-1) && (
          <p className={`note ${st.log.at(-1)!.ok ? '' : 'bad'}`}>
            {st.log.at(-1)!.text}
          </p>
        )}
        <Stats
          items={[
            ['free blocks', free.free],
            ['largest free run', free.largestHole],
            ['free runs', free.holes],
            ['external fragmentation', pct(free.fragmentation)],
          ]}
        />
      </Panel>
      <Panel title="Files">
        <DataTable
          columns={[
            {
              key: 'n',
              label: 'File',
              cell: (f) => (
                <span className="row">
                  <i className="swatch" style={{ background: color(f.name) }} />{' '}
                  {f.name}
                </span>
              ),
            },
            {
              key: 'b',
              label: 'Blocks',
              cell: (f) => (
                <span className="mono small">
                  {strategy === 'linked'
                    ? f.extent.blocks.join(' → ')
                    : f.extent.blocks.join(' ')}
                </span>
              ),
            },
            {
              key: 'd',
              label: `Reads to reach part ${logical}`,
              num: true,
              cell: (f) =>
                logical < f.extent.blocks.length
                  ? accessCost(f.extent, strategy, logical).directReads
                  : '–',
            },
            {
              key: 's',
              label: 'Travel, whole file',
              num: true,
              cell: (f) => accessCost(f.extent, strategy, 0).sequentialSeek,
            },
            {
              key: 'x',
              label: '',
              cell: (f) => (
                <Button
                  small
                  kind="danger"
                  onClick={() =>
                    setOps([...ops, { type: 'delete', name: f.name }])
                  }
                >
                  Delete
                </Button>
              ),
            },
          ]}
          rows={st.files}
          rowKey={(f) => f.name}
          empty="The disk is empty."
        />
        <div className="toolbar">
          <NumberField
            label="Part to read directly"
            value={logical}
            min={0}
            max={BLOCKS - 1}
            onChange={setLogical}
          />
        </div>
      </Panel>
      <Panel title="The same operations under each strategy">
        <DataTable
          columns={[
            {
              key: 'n',
              label: 'Strategy',
              cell: (s) => <strong>{NAMES[s]}</strong>,
            },
            {
              key: 'f',
              label: 'Failed',
              num: true,
              cell: (s) => runs[s].log.filter((l) => !l.ok).length,
            },
            {
              key: 'o',
              label: 'Index blocks',
              num: true,
              cell: (s) =>
                runs[s].files.filter((f) => f.extent.indexBlock !== null)
                  .length,
            },
            {
              key: 'd',
              label: 'Direct access',
              cell: (s) =>
                ({
                  contiguous: 'one read',
                  linked: 'follows every link',
                  indexed: 'index, then block',
                })[s],
            },
            {
              key: 'g',
              label: 'Main weakness',
              cell: (s) =>
                ({
                  contiguous: 'external fragmentation, hard to grow',
                  linked: 'slow direct access, one lost link loses the rest',
                  indexed: 'an extra block per file, limited index size',
                })[s],
            },
          ]}
          rows={[...FILE_ALLOCATIONS]}
          rowKey={(s) => s}
          selected={strategy}
          onSelect={setStrategy}
        />
        <Hint>
          With the starting disk, create a 24-block file. Contiguous allocation
          refuses it although 29 blocks are free, because no single run is long
          enough.
        </Hint>
      </Panel>
    </>
  );
}
