import { useMemo, useState } from 'react';
import {
  compareWithPaging,
  overlappingSegments,
  translateSegment,
  type Segment,
} from '../../kernel/memory/Segmentation';
import { Hint } from '../../ui/Hint';
import {
  DataTable,
  NumberField,
  Panel,
  Segmented,
  Select,
} from '../../ui/controls';
import { hue } from '../../ui/format';

const DEFAULT: Segment[] = [
  { name: 'code', base: 1400, limit: 1000, access: 'rx' },
  { name: 'data', base: 6300, limit: 400, access: 'rw' },
  { name: 'heap', base: 4300, limit: 1100, access: 'rw' },
  { name: 'stack', base: 3200, limit: 700, access: 'rw' },
];

export function Segments() {
  const [table, setTable] = useState(DEFAULT);
  const [segment, setSegment] = useState(1);
  const [offset, setOffset] = useState(53);
  const [want, setWant] = useState<'r' | 'w' | 'x'>('r');
  const [pageSize, setPageSize] = useState('512');
  const t = translateSegment(table, segment, offset, want);
  const overlaps = overlappingSegments(table);
  const cmp = useMemo(
    () => compareWithPaging(table, Number(pageSize)),
    [table, pageSize],
  );
  const top = Math.max(1000, ...table.map((s) => s.base + s.limit)) * 1.08;
  const edit = (i: number, p: Partial<Segment>) =>
    setTable((x) => x.map((s, k) => (k === i ? { ...s, ...p } : s)));
  return (
    <div className="page">
      <div className="cols wide">
        <Panel title="Segment table">
          {table.map((s, i) => (
            <div key={i} className="row end">
              <i
                className="swatch"
                style={{ background: hue(i), alignSelf: 'center' }}
              />
              <strong style={{ width: 50, alignSelf: 'center' }}>
                {i} {s.name}
              </strong>
              <NumberField
                label="Base"
                value={s.base}
                min={0}
                max={60000}
                onChange={(base) => edit(i, { base })}
              />
              <NumberField
                label="Limit"
                value={s.limit}
                min={0}
                max={60000}
                onChange={(limit) => edit(i, { limit })}
              />
              <Select
                label="Access"
                value={s.access}
                onChange={(access) => edit(i, { access })}
                options={['r', 'rw', 'rx', 'rwx'].map((value) => ({
                  value,
                  label: value,
                }))}
              />
            </div>
          ))}
          {overlaps.length > 0 && (
            <p className="note warn">
              Overlapping:{' '}
              {overlaps
                .map(([a, b]) => `${table[a].name} and ${table[b].name}`)
                .join('; ')}
              . Two segments then share physical memory.
            </p>
          )}
        </Panel>
        <Panel title="Reference">
          <div className="toolbar">
            <Select
              label="Segment"
              value={String(segment)}
              onChange={(v) => setSegment(Number(v))}
              options={[
                ...table.map((s, i) => ({
                  value: String(i),
                  label: `${i} ${s.name}`,
                })),
                {
                  value: String(table.length),
                  label: `${table.length} (not in the table)`,
                },
              ]}
            />
            <NumberField
              label="Offset"
              value={offset}
              min={0}
              max={100000}
              onChange={setOffset}
            />
            <Segmented
              label="Operation"
              value={want}
              onChange={setWant}
              options={[
                { value: 'r', label: 'read' },
                { value: 'w', label: 'write' },
                { value: 'x', label: 'execute' },
              ]}
            />
          </div>
          <p className={`note ${t.ok ? 'good' : 'bad'}`}>{t.explanation}</p>
          <div
            className="mem-bar"
            role="img"
            aria-label="Segments in physical memory"
          >
            {table.map((s, i) => (
              <span
                key={i}
                style={{
                  left: `${(100 * s.base) / top}%`,
                  width: `${(100 * s.limit) / top}%`,
                  ['--cell' as string]: hue(i),
                }}
                title={`${s.name}: ${s.base} to ${s.base + s.limit - 1}`}
              >
                <b>{s.name}</b>
              </span>
            ))}
            {t.physical !== null && (
              <i
                style={{ left: `${(100 * t.physical) / top}%` }}
                title={`Physical address ${t.physical}`}
              />
            )}
          </div>
          <div className="row spread mono small muted">
            <span>0</span>
            <span>{Math.round(top)}</span>
          </div>
        </Panel>
      </div>
      <Panel title="The same process with paging">
        <div className="row">
          <Select
            label="Page size"
            value={pageSize}
            onChange={setPageSize}
            options={['256', '512', '1024', '4096'].map((value) => ({
              value,
              label: `${value} bytes`,
            }))}
          />
        </div>
        <DataTable
          columns={[
            { key: 'm', label: 'Measure', cell: (r) => r[0] },
            { key: 's', label: 'Segmentation', num: true, cell: (r) => r[1] },
            { key: 'p', label: 'Paging', num: true, cell: (r) => r[2] },
          ]}
          rows={[
            ['Table entries', cmp.segmentEntries, cmp.pagingEntries],
            ['Bytes lost inside allocations', 0, cmp.pagingInternal],
            ['External fragmentation possible', 'yes', 'no'],
            ['Visible to the programmer', 'yes', 'no'],
          ]}
        />
        <Hint>
          Segments follow the program’s structure, so protection and sharing are
          natural, but they vary in size and leave holes. Pages are uniform, so
          any free frame will do.
        </Hint>
      </Panel>
    </div>
  );
}
