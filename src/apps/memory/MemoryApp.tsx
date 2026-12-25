import { useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import { Tabs } from '../../ui/controls';
import { Buddy, Contiguous } from './Allocation';
import { LiveMemory } from './LiveMemory';
import { Replacement } from './Replacement';
import { Segments } from './Segments';
import { Translation } from './Translation';

const TABS = [
  { value: 'live', label: 'Live memory' },
  { value: 'replacement', label: 'Page replacement' },
  { value: 'translation', label: 'Translation and TLB' },
  { value: 'contiguous', label: 'Contiguous allocation' },
  { value: 'buddy', label: 'Buddy system' },
  { value: 'segments', label: 'Segmentation' },
] as const;
type Tab = (typeof TABS)[number]['value'];

export default function MemoryApp({ params, act }: AppProps) {
  const [tab, setTab] = useState<Tab>((params.tab as Tab) ?? 'live');
  const View = {
    live: LiveMemory,
    replacement: Replacement,
    translation: Translation,
    contiguous: Contiguous,
    buddy: Buddy,
    segments: Segments,
  }[tab];
  return (
    <div className="app">
      <Tabs
        label="Memory Lab"
        value={tab}
        onChange={(t) => {
          setTab(t);
          act(`open ${t}`, [{ op: 'COMPUTE', ms: 1 }]);
        }}
        tabs={[...TABS]}
      />
      <View />
    </div>
  );
}
