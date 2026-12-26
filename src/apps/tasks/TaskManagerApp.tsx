import { useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import type { ProcessView } from '../../kernel/debugging/View';
import { command, useKernel, useView } from '../../stores/kernel';
import { notify } from '../../stores/ui';
import {
  Button,
  Check,
  DataTable,
  NumberField,
  Panel,
  Segmented,
  type Column,
} from '../../ui/controls';
import { num, pct, procColor } from '../../ui/format';
import { instrText } from '../../ui/instr';
import { PageTable, StateTag } from '../../ui/kernelViews';

function tree(ps: ProcessView[]): { p: ProcessView; depth: number }[] {
  const out: { p: ProcessView; depth: number }[] = [];
  const known = new Set(ps.map((p) => p.pid));
  const walk = (p: ProcessView, depth: number) => {
    out.push({ p, depth });
    ps.filter((c) => c.ppid === p.pid).forEach((c) => walk(c, depth + 1));
  };
  ps.filter((p) => !known.has(p.ppid)).forEach((p) => walk(p, 0));
  return out;
}

export default function TaskManagerApp({ act }: AppProps) {
  const view = useView();
  const live = useKernel((s) => s.past === null);
  const share = useKernel((s) => s.share);
  const [selected, setSelected] = useState<number | null>(null);
  const [mode, setMode] = useState<'list' | 'tree'>('list');
  const [finished, setFinished] = useState(false);
  if (!view) return null;

  const shown = view.processes.filter(
    (p) => finished || p.state !== 'TERMINATED' || !p.reaped,
  );
  const rows =
    mode === 'tree'
      ? tree(shown)
      : [...shown]
          .sort(
            (a, b) =>
              (share[b.pid] ?? 0) - (share[a.pid] ?? 0) || a.pid - b.pid,
          )
          .map((p) => ({ p, depth: 0 }));
  const proc = view.processes.find((p) => p.pid === selected);

  const run = (c: Parameters<typeof command>[0], label: string) => {
    act(label, [{ op: 'COMPUTE', ms: 1 }]);
    void command(c).then(
      (r) => !r.ok && notify('Not possible', r.error, 'warn'),
    );
  };

  const columns: Column<{ p: ProcessView; depth: number }>[] = [
    { key: 'pid', label: 'PID', num: true, cell: ({ p }) => p.pid },
    {
      key: 'name',
      label: 'Name',
      cell: ({ p, depth }) => (
        <span
          className="row"
          style={{ paddingLeft: depth * 16, flexWrap: 'nowrap' }}
        >
          <i className="swatch" style={{ background: procColor(p.pid) }} />
          <strong>{p.name}</strong>
        </span>
      ),
    },
    {
      key: 'state',
      label: 'State',
      cell: ({ p }) =>
        p.state === 'TERMINATED' && !p.reaped ? (
          <span className="tag bad">zombie</span>
        ) : (
          <StateTag state={p.state} />
        ),
    },
    {
      key: 'cpu',
      label: 'CPU',
      num: true,
      cell: ({ p }) => (live ? pct(share[p.pid] ?? 0, 0) : '–'),
    },
    {
      key: 'mem',
      label: 'Frames',
      num: true,
      cell: ({ p }) => `${p.resident}/${p.pages}`,
    },
    { key: 'prio', label: 'Priority', num: true, cell: ({ p }) => p.priority },
    { key: 'time', label: 'CPU ms', num: true, cell: ({ p }) => p.cpu },
    { key: 'wait', label: 'Waited', num: true, cell: ({ p }) => p.waiting },
    {
      key: 'cs',
      label: 'Switches',
      num: true,
      cell: ({ p }) => p.contextSwitches,
    },
    { key: 'ppid', label: 'Parent', num: true, cell: ({ p }) => p.ppid || '–' },
  ];

  return (
    <div className="page">
      <div className="toolbar spread">
        <div className="row">
          <Segmented
            label="Layout"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'list', label: 'By CPU' },
              { value: 'tree', label: 'Process tree' },
            ]}
          />
          <Check
            label="Show finished"
            checked={finished}
            onChange={setFinished}
          />
        </div>
        <Button
          onClick={() =>
            run(
              {
                type: 'spawn',
                spec: {
                  name: 'worker',
                  pages: 3,
                  priority: 5,
                  program: Array.from({ length: 20 }, (_, i) => [
                    { op: 'COMPUTE' as const, ms: 3 },
                    {
                      op: 'MEM' as const,
                      addr: (i % 3) * view.config.pageSize,
                      write: i % 4 === 0,
                    },
                  ]).flat(),
                },
              },
              'start a worker',
            )
          }
        >
          Start a 60 ms worker
        </Button>
      </div>
      <DataTable
        caption="Simulated processes"
        columns={columns}
        rows={rows}
        rowKey={({ p }) => p.pid}
        selected={selected}
        onSelect={({ p }) => setSelected(p.pid === selected ? null : p.pid)}
      />
      {proc && (
        <Panel
          title={`Process control block: P${proc.pid} ${proc.name}`}
          actions={
            live && proc.state !== 'TERMINATED' && proc.kind !== 'system' ? (
              <>
                {proc.state.startsWith('SUSPENDED') ? (
                  <Button
                    small
                    onClick={() =>
                      run({ type: 'resume', pid: proc.pid }, 'resume')
                    }
                  >
                    Resume
                  </Button>
                ) : (
                  <Button
                    small
                    onClick={() =>
                      run({ type: 'suspend', pid: proc.pid }, 'suspend')
                    }
                  >
                    Suspend
                  </Button>
                )}
                <Button
                  small
                  kind="danger"
                  onClick={() =>
                    run({ type: 'kill', pid: proc.pid }, 'terminate')
                  }
                >
                  Terminate
                </Button>
              </>
            ) : undefined
          }
        >
          <div className="cols">
            <dl className="pairs">
              <dt>State</dt>
              <dd>
                {proc.terminationReason ?? <StateTag state={proc.state} />}
              </dd>
              <dt>Arrived</dt>
              <dd className="mono">{proc.arrival} ms</dd>
              <dt>Response</dt>
              <dd className="mono">{num(proc.response)} ms</dd>
              <dt>Turnaround</dt>
              <dd className="mono">{num(proc.turnaround)} ms</dd>
              <dt>Blocked</dt>
              <dd className="mono">{proc.blocked} ms</dd>
              <dt>Page faults</dt>
              <dd className="mono">
                {proc.pageFaults} in {proc.memoryRefs} references
              </dd>
              <dt>Children</dt>
              <dd className="mono">
                {proc.children.map((c) => `P${c}`).join(', ') || '–'}
              </dd>
              <dt>Holds</dt>
              <dd className="mono">{proc.owns.join(', ') || '–'}</dd>
              <dt>Open files</dt>
              <dd className="mono">
                {proc.openFiles.map((f) => `${f.fd}: ${f.path}`).join(', ') ||
                  '–'}
              </dd>
            </dl>
            <div className="stack">
              {live &&
                proc.state !== 'TERMINATED' &&
                proc.kind !== 'system' && (
                  <NumberField
                    key={proc.pid}
                    label={`Priority (${view.config.priorityOrder} wins)`}
                    value={proc.priority}
                    min={0}
                    max={99}
                    onChange={(priority) =>
                      run({ type: 'nice', pid: proc.pid, priority }, 'renice')
                    }
                  />
                )}
              {proc.threads.map((t) => (
                <div key={t.tid}>
                  <strong>
                    {t.name} <span className="muted mono">tid {t.tid}</span>
                  </strong>
                  <p className="mono small">
                    pc {t.pc}:{' '}
                    {t.wait
                      ? `blocked on ${t.wait.reason}${t.wait.target !== undefined ? ` (${t.wait.target})` : ''}`
                      : instrText(t.upcoming[0])}
                  </p>
                  <p className="mono small muted">
                    {Object.entries(t.regs)
                      .slice(0, 6)
                      .map(([k, v]) => `${k}=${String(v).slice(0, 24)}`)
                      .join('  ') || 'registers empty'}
                  </p>
                </div>
              ))}
            </div>
          </div>
          <PageTable view={view} proc={proc} />
        </Panel>
      )}
      {!proc && (
        <p className="muted">
          Select a process to inspect its control block, page table and threads.
        </p>
      )}
    </div>
  );
}
