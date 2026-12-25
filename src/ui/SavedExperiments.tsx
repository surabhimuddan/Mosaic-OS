import { useCallback, useEffect, useState } from 'react';
import { deleteExperiment, listExperiments, putExperiment } from '../storage/db';
import type { Experiment } from '../storage/schemas';
import { notify } from '../stores/ui';
import { Button } from './controls';

/** Save the current lab input under a name, and load it again. `onLoad` must validate what it gets. */
export function SavedExperiments({
  kind,
  data,
  onLoad,
}: {
  kind: Experiment['kind'];
  data: Record<string, unknown>;
  onLoad: (data: Record<string, unknown>) => void;
}) {
  const [items, setItems] = useState<Experiment[]>([]);
  const [name, setName] = useState('');
  const refresh = useCallback(() => void listExperiments(kind).then(setItems), [kind]);
  useEffect(refresh, [refresh]);
  const save = async () => {
    const ok = await putExperiment({
      id: crypto.randomUUID(),
      kind,
      name: name.trim() || new Date().toLocaleString(),
      createdAt: Date.now(),
      data,
    });
    if (!ok)
      return notify('Not saved', 'This browser refuses to store data. Private windows often do.', 'bad');
    setName('');
    refresh();
  };
  const load = (e: Experiment) => {
    try {
      onLoad(e.data);
      notify(`Loaded “${e.name}”`, undefined, 'good');
    } catch (err) {
      notify('This experiment cannot be loaded', (err as Error).message, 'bad');
    }
  };
  return (
    <details>
      <summary>Saved experiments ({items.length})</summary>
      <div className="stack tight" style={{ paddingTop: 8 }}>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <input
            className="input"
            style={{ width: 220 }}
            aria-label="Experiment name"
            placeholder="Name this input"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit">Save input</Button>
        </form>
        {items.map((e) => (
          <div key={e.id} className="row">
            <span className="grow">{e.name}</span>
            <Button small onClick={() => load(e)}>
              Load
            </Button>
            <Button
              small
              kind="danger"
              aria-label={`Delete ${e.name}`}
              onClick={() => void deleteExperiment(e.id).then(refresh)}
            >
              Delete
            </Button>
          </div>
        ))}
      </div>
    </details>
  );
}
