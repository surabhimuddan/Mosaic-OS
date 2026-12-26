import { useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import { Tabs } from '../../ui/controls';
import { Banker } from './Banker';
import { GraphLab } from './GraphLab';
import { LiveLocks, Prevention } from './LiveLocks';

const TABS = [
  { value: 'graph', label: 'Resource graph' },
  { value: 'banker', label: "Banker's algorithm" },
  { value: 'prevention', label: 'Prevention' },
  { value: 'live', label: 'Live machine' },
] as const;
type Tab = (typeof TABS)[number]['value'];

export default function DeadlockApp({ params, act }: AppProps) {
  const [tab, setTab] = useState<Tab>((params.tab as Tab) ?? 'graph');
  const View = {
    graph: GraphLab,
    banker: Banker,
    prevention: Prevention,
    live: LiveLocks,
  }[tab];
  return (
    <div className="app">
      <Tabs
        label="Deadlock Lab"
        value={tab}
        onChange={(t) => {
          setTab(t);
          act(`open ${t}`, [{ op: 'COMPUTE', ms: 1 }]);
        }}
        tabs={[...TABS]}
      />
      <div className="page">
        <View />
      </div>
    </div>
  );
}
