import { useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import { Tabs } from '../../ui/controls';
import { LABS, SyncLab, type LabId } from './SyncLab';

export default function SyncApp({ params, act }: AppProps) {
  const [lab, setLab] = useState<LabId>((params.lab as LabId) ?? 'race');
  return (
    <div className="app">
      <Tabs
        label="Concurrency Lab"
        value={lab}
        onChange={(l) => {
          setLab(l);
          act(`open the ${l} lab`, [{ op: 'COMPUTE', ms: 1 }]);
        }}
        tabs={LABS.map(({ id, label }) => ({ value: id, label }))}
      />
      <div className="page">
        <SyncLab key={lab} id={lab} />
      </div>
    </div>
  );
}
