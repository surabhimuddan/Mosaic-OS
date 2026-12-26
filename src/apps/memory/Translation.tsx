import { useMemo, useState } from 'react';
import {
  demandPagingAccessTime,
  effectiveAccessTime,
  simulateTlb,
  translate,
} from '../../kernel/memory/AddressTranslation';
import { parseReferenceString } from '../../kernel/memory/PageReplacement';
import { Hint } from '../../ui/Hint';
import { Cell } from '../../ui/charts';
import {
  NumberField,
  Panel,
  Segmented,
  Select,
  Stats,
  TextField,
} from '../../ui/controls';
import { hue, num, pct } from '../../ui/format';
import { StepControls, useStepper } from '../../ui/stepper';

const parseTable = (text: string): (number | null)[] => {
  const cells = text
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (!cells.length || cells.length > 32)
    throw new Error('Enter 1 to 32 page table entries.');
  return cells.map((c) => {
    if (c === '-' || c === '–') return null;
    if (!/^\d{1,4}$/.test(c))
      throw new Error(
        `"${c}" is not a frame number. Use - for a page that is not in memory.`,
      );
    return Number(c);
  });
};

export function Translation() {
  const [address, setAddress] = useState(2500);
  const [size, setSize] = useState('1024');
  const [table, setTable] = useState('3 6 5 - 1 7');
  const pageSize = Number(size);
  const parsed = useMemo(() => {
    try {
      return { table: parseTable(table), error: null };
    } catch (e) {
      return { table: null, error: (e as Error).message };
    }
  }, [table]);
  const t = parsed.table && translate(address, pageSize, parsed.table);
  const offsetBits = Math.log2(pageSize);
  const pageBits = Math.max(
    1,
    Math.ceil(Math.log2(Math.max(2, parsed.table?.length ?? 2))),
  );
  const bits = address.toString(2).padStart(pageBits + offsetBits, '0');
  return (
    <div className="page">
      <Panel title="From virtual to physical address">
        <div className="toolbar">
          <NumberField
            label="Virtual address"
            value={address}
            min={0}
            max={10_000_000}
            onChange={setAddress}
          />
          <Select
            label="Page size"
            value={size}
            onChange={setSize}
            options={['256', '512', '1024', '2048', '4096'].map((value) => ({
              value,
              label: `${value} bytes`,
            }))}
          />
          <div className="grow" style={{ minWidth: 220 }}>
            <TextField
              mono
              label="Page table: frame of page 0, 1, 2… (- if not resident)"
              value={table}
              onChange={setTable}
              invalid={parsed.error !== null}
            />
          </div>
        </div>
        {parsed.error && <p className="note bad">{parsed.error}</p>}
        {t && parsed.table && (
          <>
            <div className="translate">
              <div>
                <span className="legend-label">
                  Virtual address {address} in binary
                </span>
                <div className="bits mono">
                  <span className="hi" title="Page number">
                    {bits.slice(0, -offsetBits)}
                  </span>
                  <span className="lo" title="Offset">
                    {bits.slice(-offsetBits)}
                  </span>
                </div>
                <span className="small muted">
                  page {t.page}, offset {t.offset} ({offsetBits} bits)
                </span>
              </div>
              <div>
                <span className="legend-label">Page table</span>
                <div className="cells">
                  {parsed.table.map((f, i) => (
                    <Cell
                      key={i}
                      size={44}
                      color={f === null ? undefined : hue(i)}
                      state={
                        i === t.page ? 'on' : f === null ? 'free' : undefined
                      }
                      title={
                        f === null
                          ? `Page ${i} is on disk`
                          : `Page ${i} is in frame ${f}`
                      }
                    >
                      {f ?? '–'}
                      <small>page {i}</small>
                    </Cell>
                  ))}
                </div>
              </div>
              <div>
                <span className="legend-label">Physical address</span>
                <div className="bits mono">
                  {t.physical === null ? (
                    '–'
                  ) : (
                    <>
                      <span className="hi">{t.frame!.toString(2)}</span>
                      <span className="lo">{bits.slice(-offsetBits)}</span>
                    </>
                  )}
                </div>
                <span className="small muted">
                  {t.physical === null
                    ? 'no frame'
                    : `${t.frame} × ${pageSize} + ${t.offset} = ${t.physical}`}
                </span>
              </div>
            </div>
            <p
              className={`note ${t.status === 'ok' ? 'good' : t.status === 'invalid' ? 'bad' : 'warn'}`}
            >
              {t.explanation}
            </p>
          </>
        )}
        <Hint>
          The offset passes through unchanged because pages and frames have the
          same size. A page that is not resident causes a page fault, which is
          normal. A page outside the table is an error.
        </Hint>
      </Panel>
      <Tlb />
      <DemandPaging />
    </div>
  );
}

function Tlb() {
  const [refs, setRefs] = useState('0 1 0 2 1 0 3 0 1 4 0 1 2 0 1');
  const [entries, setEntries] = useState(3);
  const [policy, setPolicy] = useState<'lru' | 'fifo'>('lru');
  const [tlbNs, setTlbNs] = useState(10);
  const [memNs, setMemNs] = useState(100);
  const [levels, setLevels] = useState(1);
  const run = useMemo(() => {
    try {
      return {
        r: simulateTlb(
          parseReferenceString(refs).map((x) => x.page),
          entries,
          policy,
        ),
        error: null,
      };
    } catch (e) {
      return { r: null, error: (e as Error).message };
    }
  }, [refs, entries, policy]);
  const s = useStepper(run.r?.steps.length ?? 0, run);
  const r = run.r;
  const theory = r ? effectiveAccessTime(r.hitRatio, tlbNs, memNs, levels) : 0;
  // add up the cost per reference instead of using the formula
  const measured = r
    ? r.steps.reduce(
        (a, x) => a + tlbNs + (x.hit ? 0 : levels * memNs) + memNs,
        0,
      ) / r.steps.length
    : 0;
  const step = r?.steps[s.index];
  return (
    <Panel title="Translation lookaside buffer and effective access time">
      <div className="toolbar">
        <div className="grow" style={{ minWidth: 220 }}>
          <TextField
            mono
            label="Pages referenced"
            value={refs}
            onChange={setRefs}
            invalid={run.error !== null}
          />
        </div>
        <NumberField
          label="TLB entries"
          value={entries}
          min={1}
          max={16}
          onChange={setEntries}
        />
        <Segmented
          label="TLB replacement"
          value={policy}
          onChange={setPolicy}
          options={[
            { value: 'lru', label: 'LRU' },
            { value: 'fifo', label: 'FIFO' },
          ]}
        />
      </div>
      {run.error && <p className="note bad">{run.error}</p>}
      {r && step && (
        <>
          <div className="cells">
            {r.steps.map((x, i) => (
              <Cell
                key={i}
                size={32}
                state={
                  i === s.index
                    ? 'on'
                    : i > s.index
                      ? 'free'
                      : x.hit
                        ? 'hit'
                        : 'fault'
                }
                title={`Reference ${i + 1}: page ${x.page}, ${x.hit ? 'hit' : 'miss'}`}
                onClick={() => s.go(i)}
              >
                {x.page}
              </Cell>
            ))}
          </div>
          <StepControls s={s} noun="Reference" />
          <div className="row">
            <span className="muted">TLB now holds, next victim first:</span>
            {step.entries.map((p) => (
              <Cell key={p} size={32} color={hue(p)}>
                {p}
              </Cell>
            ))}
            <span className={`tag ${step.hit ? 'good' : 'bad'}`}>
              {step.hit
                ? 'hit'
                : `miss${step.evicted !== null ? `, evicts ${step.evicted}` : ''}`}
            </span>
          </div>
          <div className="toolbar">
            <NumberField
              label="TLB lookup (ns)"
              value={tlbNs}
              min={0}
              max={1000}
              onChange={setTlbNs}
            />
            <NumberField
              label="Memory access (ns)"
              value={memNs}
              min={1}
              max={10000}
              onChange={setMemNs}
            />
            <NumberField
              label="Page table levels"
              value={levels}
              min={1}
              max={5}
              onChange={setLevels}
            />
          </div>
          <Stats
            items={[
              ['hit ratio', pct(r.hitRatio)],
              ['formula (ns)', num(theory)],
              ['summed over the run (ns)', num(measured)],
              [
                'difference',
                num(Math.abs(theory - measured) < 1e-9 ? 0 : theory - measured),
              ],
            ]}
          />
          <pre className="formula">
            {`EAT = h × (t + m) + (1 − h) × (t + ${levels === 1 ? '2m' : `${levels + 1}m`})
    = ${num(r.hitRatio, 4)} × ${tlbNs + memNs} + ${num(1 - r.hitRatio, 4)} × ${tlbNs + (levels + 1) * memNs} = ${num(theory)} ns`}
          </pre>
        </>
      )}
    </Panel>
  );
}

function DemandPaging() {
  const [oneIn, setOneIn] = useState(1000);
  const [mem, setMem] = useState(200);
  const [fault, setFault] = useState(8);
  const p = 1 / oneIn;
  const t = demandPagingAccessTime(p, mem, fault * 1e6);
  return (
    <Panel title="What a page fault really costs">
      <div className="toolbar">
        <NumberField
          label="One fault every … accesses"
          value={oneIn}
          min={1}
          max={100_000_000}
          onChange={setOneIn}
        />
        <NumberField
          label="Memory access (ns)"
          value={mem}
          min={1}
          max={10000}
          onChange={setMem}
        />
        <NumberField
          label="Fault service (ms)"
          value={fault}
          min={1}
          max={1000}
          onChange={setFault}
        />
      </div>
      <pre className="formula">{`(1 − p) × ${mem} + p × ${fault * 1e6} = ${num(t)} ns, which is ${num(t / mem, 1)} times slower than memory`}</pre>
      <Hint>
        To lose less than 10% of speed with these numbers, fewer than one access
        in {Math.ceil((fault * 1e6 - mem) / (0.1 * mem)).toLocaleString('en')}{' '}
        may fault.
      </Hint>
    </Panel>
  );
}
