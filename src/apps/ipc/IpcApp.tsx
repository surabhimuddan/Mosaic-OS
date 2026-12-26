import { useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import { SCENARIOS } from '../../features/scenarios/scenarios';
import { ScenarioPlayer } from '../../ui/ScenarioPlayer';
import { DataTable, Panel, Select, Tabs } from '../../ui/controls';

type Tab = 'scenarios' | 'compare';

export default function IpcApp({ params, act }: AppProps) {
  const [tab, setTab] = useState<Tab>('scenarios');
  const [id, setId] = useState(
    SCENARIOS.some((s) => s.id === params.scenario)
      ? params.scenario!
      : 'message-passing',
  );
  return (
    <div className="app">
      <Tabs
        label="Processes and IPC"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'scenarios', label: 'Scenarios' },
          { value: 'compare', label: 'Mechanisms compared' },
        ]}
      />
      <div className="page">
        {tab === 'scenarios' ? (
          <>
            <Select
              label="Scenario"
              value={id}
              onChange={(v) => {
                setId(v);
                act(`load ${v}`, [{ op: 'COMPUTE', ms: 1 }]);
              }}
              options={SCENARIOS.map((s) => ({ value: s.id, label: s.title }))}
            />
            <ScenarioPlayer
              key={id}
              id={id}
              showMemory={id === 'demand-paging' || id === 'thrashing'}
            />
          </>
        ) : (
          <Compare />
        )}
      </div>
    </div>
  );
}

const ROWS = [
  {
    m: 'Pipe',
    data: 'Byte stream, one direction',
    sync: 'Reader sleeps on empty, writer on full',
    copies: 'Two: sender to kernel, kernel to receiver',
    use: 'Joining commands in a shell',
  },
  {
    m: 'Message queue',
    data: 'Separate messages with boundaries',
    sync: 'Built in, or non-blocking on request',
    copies: 'Two',
    use: 'Work handed to a pool of servers',
  },
  {
    m: 'Shared memory',
    data: 'Any structure, both directions',
    sync: 'None: add a semaphore or mutex',
    copies: 'None after setup',
    use: 'Large data, such as video frames',
  },
  {
    m: 'Signal',
    data: 'Only a number',
    sync: 'Interrupts the receiver at any point',
    copies: 'None',
    use: 'Terminate, stop, child has exited',
  },
  {
    m: 'Socket',
    data: 'Stream or datagrams',
    sync: 'Built in',
    copies: 'Two or more',
    use: 'Processes on different machines',
  },
];

function Compare() {
  return (
    <>
      <DataTable
        caption="Ways for processes to communicate"
        columns={[
          { key: 'm', label: 'Mechanism', cell: (r) => <strong>{r.m}</strong> },
          { key: 'd', label: 'What travels', cell: (r) => r.data },
          { key: 's', label: 'Synchronisation', cell: (r) => r.sync },
          { key: 'c', label: 'Copies', cell: (r) => r.copies },
          { key: 'u', label: 'Typical use', cell: (r) => r.use },
        ]}
        rows={ROWS}
        rowKey={(r) => r.m}
      />
      <div className="cols">
        <Panel title="Message passing">
          <p>
            Every message is a system call, so the kernel copies data and wakes
            the receiver. That costs time per message and needs no extra
            synchronisation.
          </p>
          <p className="muted">
            Scenario: Message passing. Count the system calls.
          </p>
        </Panel>
        <Panel title="Shared memory">
          <p>
            After setup, reads and writes are ordinary memory accesses. The
            kernel no longer sees them, so it cannot order them either: that
            becomes your job.
          </p>
          <p className="muted">
            Scenario: Shared memory with a semaphore pair.
          </p>
        </Panel>
        <Panel title="Threads or processes?">
          <p>
            Threads of one process share its address space, open files and page
            table. Switching between them keeps the TLB valid. A crash in one
            ends all of them.
          </p>
          <p className="muted">
            Scenario: Threads versus processes. Compare the memory.
          </p>
        </Panel>
      </div>
      <p className="small muted">
        In MOSAIC, one bounded channel models both pipes and message queues, and
        suspend, resume and kill stand in for signals. Sockets are listed for
        comparison only.
      </p>
    </>
  );
}
