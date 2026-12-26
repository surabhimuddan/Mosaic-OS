import { useState } from 'react';
import { command, useHistory, useView } from '../../stores/kernel';
import { notify } from '../../stores/ui';
import {
  Button,
  DataTable,
  NumberField,
  Panel,
  Select,
  Stats,
} from '../../ui/controls';
import { ONLINE_REPLACEMENT } from '../../kernel/core/SystemConfig';
import { translate } from '../../kernel/memory/AddressTranslation';
import { pct } from '../../ui/format';
import {
  EventList,
  FrameGrid,
  PageTable,
  ProcChip,
} from '../../ui/kernelViews';

export function LiveMemory() {
  const view = useView();
  const { log } = useHistory();
  const [pid, setPid] = useState<number | null>(null);
  const [frames, setFrames] = useState<number | null>(null);
  const [address, setAddress] = useState(100);
  if (!view) return null;
  const withPages = view.processes.filter(
    (p) => p.pages > 0 && p.state !== 'TERMINATED',
  );
  const picked = withPages.find((p) => p.pid === pid);
  const proc = picked ?? withPages[0];
  const table = view.tables.find((t) => t.pid === proc?.pid)?.entries ?? [];
  const t =
    proc &&
    translate(
      address,
      view.config.pageSize,
      table.map((e) => (e.present ? e.frame : null)),
    );
  const faults = log
    .filter((e) =>
      ['PAGE_FAULT', 'PAGE_EVICTED', 'PAGE_LOADED', 'PAGE_WRITEBACK'].includes(
        e.type,
      ),
    )
    .slice(-12)
    .reverse();
  const { counters: c } = view;
  const run = (p: ReturnType<typeof command>) =>
    void p.then((r) => !r.ok && notify('Not possible', r.error, 'warn'));
  return (
    <div className="page">
      <Stats
        items={[
          [
            'frames in use',
            `${view.frames.filter((f) => f.pid !== null || f.kernel).length}/${view.frames.length}`,
          ],
          ['page faults', c.pageFaults],
          ['fault rate', c.memoryRefs ? pct(c.pageFaults / c.memoryRefs) : '–'],
          ['evictions', c.evictions],
          ['dirty write-backs', c.dirtyEvictions],
          [
            'TLB hit rate',
            c.tlbHits + c.tlbMisses
              ? pct(c.tlbHits / (c.tlbHits + c.tlbMisses))
              : '–',
          ],
        ]}
      />
      <Panel title="Physical frames">
        <FrameGrid
          view={view}
          focusPid={picked?.pid}
          onPick={setPid}
          size={42}
        />
        <p className="small muted">
          Each cell reads process·page. A corner mark means modified, stripes
          mean a disk transfer is in progress, K belongs to the kernel.
        </p>
        <div className="toolbar">
          <NumberField
            label="Physical frames"
            value={frames ?? view.frames.length}
            min={view.config.kernelFrames + 1}
            max={256}
            onChange={setFrames}
          />
          <Button
            disabled={frames === null || frames === view.frames.length}
            onClick={() => {
              run(command({ type: 'resizeFrames', frames: frames! }));
              setFrames(null);
            }}
          >
            Resize RAM
          </Button>
          <Select
            label="Replacement"
            value={view.config.replacement}
            onChange={(replacement) =>
              run(command({ type: 'configure', patch: { replacement } }))
            }
            options={ONLINE_REPLACEMENT.map((value) => ({
              value,
              label: value.toUpperCase(),
            }))}
          />
          <Button
            onClick={() =>
              run(
                command({
                  type: 'spawn',
                  spec: {
                    name: 'memhog',
                    pages: 24,
                    priority: 5,
                    program: Array.from({ length: 72 }, (_, i) => [
                      {
                        op: 'MEM' as const,
                        addr: (i % 24) * view.config.pageSize,
                        write: i % 3 === 0,
                      },
                      { op: 'COMPUTE' as const, ms: 1 },
                    ]).flat(),
                  },
                }),
              )
            }
          >
            Start a process that touches 24 pages
          </Button>
        </div>
      </Panel>
      {proc && (
        <div className="cols wide">
          <Panel title="Address space">
            <Select
              label="Process"
              value={String(proc.pid)}
              onChange={(v) => setPid(Number(v))}
              options={withPages.map((p) => ({
                value: String(p.pid),
                label: `P${p.pid} ${p.name}`,
              }))}
            />
            <PageTable view={view} proc={proc} />
          </Panel>
          <Panel title="Translate an address now">
            <NumberField
              label="Virtual address"
              value={address}
              min={0}
              max={1_000_000}
              onChange={setAddress}
            />
            <p
              className={`note ${t!.status === 'ok' ? 'good' : t!.status === 'invalid' ? 'bad' : 'warn'}`}
            >
              {t!.explanation}
            </p>
            <h3>TLB</h3>
            <DataTable
              columns={[
                {
                  key: 'p',
                  label: 'Process',
                  cell: (e) => (
                    <ProcChip
                      pid={e.pid}
                      name={
                        view.processes.find((p) => p.pid === e.pid)?.name ?? ''
                      }
                    />
                  ),
                },
                { key: 'v', label: 'Page', num: true, cell: (e) => e.page },
                { key: 'f', label: 'Frame', num: true, cell: (e) => e.frame },
              ]}
              rows={view.tlb}
              rowKey={(e) => `${e.pid}-${e.page}`}
              empty="Empty: flushed by the last process switch."
            />
          </Panel>
        </div>
      )}
      <Panel title="Latest paging events">
        <EventList
          events={faults}
          config={view.config}
          emptyText="No page fault yet."
        />
      </Panel>
    </div>
  );
}
