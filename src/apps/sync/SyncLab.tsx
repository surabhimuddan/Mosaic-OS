import { useMemo, useState, type ReactNode } from 'react';
import type {
  VmProblem,
  VmState,
} from '../../kernel/synchronization/ConcurrencyVM';
import {
  criticalSectionProblem,
  diningProblem,
  petersonProblem,
  producerConsumerProblem,
  raceProblem,
  readersWritersProblem,
  type BufferVariant,
  type DiningStrategy,
  type RwPolicy,
} from '../../kernel/synchronization/Problems';
import { Hint } from '../../ui/Hint';
import { NumberField, Select } from '../../ui/controls';
import {
  BufferBelt,
  DiningTable,
  PetersonGate,
  RaceDesk,
  ReadingRoom,
  Sections,
} from './visuals';
import { VmPlayer } from './VmPlayer';

export const LABS = [
  { id: 'race', label: 'Race condition' },
  { id: 'critical', label: 'Critical section' },
  { id: 'peterson', label: 'Peterson' },
  { id: 'producer', label: 'Producer–consumer' },
  { id: 'readers', label: 'Readers–writers' },
  { id: 'dining', label: 'Dining philosophers' },
] as const;
export type LabId = (typeof LABS)[number]['id'];

interface Setup {
  problem: VmProblem;
  controls: ReactNode;
  visual: (s: VmState) => ReactNode;
  hint: ReactNode;
}

export function SyncLab({ id }: { id: LabId }) {
  const Lab = {
    race: Race,
    critical: Critical,
    peterson: Peterson,
    producer: Producer,
    readers: Readers,
    dining: Dining,
  }[id];
  return <Lab />;
}

function Frame({ problem, controls, visual, hint }: Setup) {
  return (
    <>
      <div className="toolbar">{controls}</div>
      <VmPlayer problem={problem} visual={visual} />
      <Hint>{hint}</Hint>
    </>
  );
}

const choose = <T extends string>(names: Record<T, string>) =>
  (Object.keys(names) as T[]).map((value) => ({ value, label: names[value] }));

function Race() {
  const [guard, setGuard] = useState<'none' | 'mutex' | 'semaphore'>('none');
  const [n, setN] = useState(1);
  const problem = useMemo(() => raceProblem(guard, n), [guard, n]);
  return (
    <Frame
      problem={problem}
      controls={
        <>
          <Select
            label="Protection"
            value={guard}
            onChange={setGuard}
            options={choose({
              none: 'None',
              mutex: 'Mutex',
              semaphore: 'Binary semaphore',
            })}
          />
          <NumberField
            label="Increments per thread"
            value={n}
            min={1}
            max={3}
            onChange={setN}
          />
        </>
      }
      visual={(s) => <RaceDesk p={problem} s={s} />}
      hint="counter++ is three instructions: read, add, write. Let T1 read, then let T2 run to the end, then finish T1. One update disappears, and it does so every time you use that schedule. Nothing here is random."
    />
  );
}

function Critical() {
  const [protocol, setProtocol] = useState<'none' | 'broken-flag' | 'mutex'>(
    'broken-flag',
  );
  const problem = useMemo(() => criticalSectionProblem(protocol), [protocol]);
  return (
    <Frame
      problem={problem}
      controls={
        <Select
          label="Entry protocol"
          value={protocol}
          onChange={setProtocol}
          options={choose({
            none: 'None',
            'broken-flag': 'Check a flag, then set it',
            mutex: 'Mutex',
          })}
        />
      }
      visual={(s) => <Sections p={problem} s={s} />}
      hint="A correct entry section gives mutual exclusion, progress and bounded waiting. Checking a flag and setting it are two steps, so both processes can pass the check before either sets the flag."
    />
  );
}

function Peterson() {
  const [variant, setVariant] = useState<'correct' | 'swapped' | 'no-turn'>(
    'correct',
  );
  const problem = useMemo(() => petersonProblem(variant), [variant]);
  return (
    <Frame
      problem={problem}
      controls={
        <Select
          label="Version"
          value={variant}
          onChange={setVariant}
          options={choose({
            correct: 'Peterson: flag, then turn',
            swapped: 'Mistake: turn, then flag',
            'no-turn': 'Mistake: flags without turn',
          })}
        />
      }
      visual={(s) => <PetersonGate p={problem} s={s} />}
      hint="This model runs one instruction at a time in program order. Real processors and compilers reorder memory operations, so Peterson’s algorithm also needs memory barriers or atomics there."
    />
  );
}

function Producer() {
  const [variant, setVariant] = useState<BufferVariant>('semaphores');
  const [capacity, setCapacity] = useState(2);
  const [producers, setProducers] = useState(1);
  const [consumers, setConsumers] = useState(1);
  const [items, setItems] = useState(3);
  // items have to divide evenly between the consumers
  let each = items;
  while ((producers * each) % consumers) each++;
  const problem = useMemo(
    () =>
      producerConsumerProblem({
        variant,
        capacity,
        producers,
        consumers,
        items: each,
      }),
    [variant, capacity, producers, consumers, each],
  );
  return (
    <Frame
      problem={problem}
      controls={
        <>
          <Select
            label="Synchronisation"
            value={variant}
            onChange={setVariant}
            options={choose({
              semaphores: 'Semaphores and mutex',
              monitor: 'Condition variables',
              'wrong-order': 'Mistake: mutex first',
              unprotected: 'None',
            })}
          />
          <NumberField
            label="Buffer slots"
            value={capacity}
            min={1}
            max={8}
            onChange={setCapacity}
          />
          <NumberField
            label="Producers"
            value={producers}
            min={1}
            max={3}
            onChange={setProducers}
          />
          <NumberField
            label="Consumers"
            value={consumers}
            min={1}
            max={3}
            onChange={setConsumers}
          />
          <NumberField
            label="Items each"
            value={items}
            min={1}
            max={4}
            onChange={setItems}
          />
          {each !== items && (
            <p className="small muted" role="status">
              Each producer makes {each}, so that {consumers} consumers can
              share them equally.
            </p>
          )}
        </>
      }
      visual={(s) => <BufferBelt p={problem} s={s} />}
      hint="The counting semaphores empty and full make a thread wait for space or for data; the mutex protects the buffer itself. Taking the mutex first means a thread can sleep while holding it, and then nobody can wake it."
    />
  );
}

function Readers() {
  const [policy, setPolicy] = useState<RwPolicy>('readers');
  const [readers, setReaders] = useState(3);
  const [writers, setWriters] = useState(1);
  const problem = useMemo(
    () =>
      readersWritersProblem({
        readers,
        writers,
        rounds: 2,
        policy,
        accessSteps: 8,
      }),
    [readers, writers, policy],
  );
  return (
    <Frame
      problem={problem}
      controls={
        <>
          <Select
            label="Policy"
            value={policy}
            onChange={setPolicy}
            options={choose({
              readers: 'Readers first',
              writers: 'Writers first',
              fair: 'Fair (turnstile)',
            })}
          />
          <NumberField
            label="Readers"
            value={readers}
            min={1}
            max={5}
            onChange={setReaders}
          />
          <NumberField
            label="Writers"
            value={writers}
            min={1}
            max={3}
            onChange={setWriters}
          />
        </>
      }
      visual={(s) => <ReadingRoom p={problem} s={s} />}
      hint="Press “Run round robin” under each policy and compare how long the writer waited. When readers come first and keep overlapping, the count of readers never reaches zero and the writer starves."
    />
  );
}

function Dining() {
  const [strategy, setStrategy] = useState<DiningStrategy>('naive');
  const [n, setN] = useState(5);
  const problem = useMemo(() => diningProblem(n, 1, strategy), [n, strategy]);
  return (
    <Frame
      problem={problem}
      controls={
        <>
          <Select
            label="Strategy"
            value={strategy}
            onChange={setStrategy}
            options={choose({
              naive: 'Left fork, then right',
              ordered: 'Lower-numbered fork first',
              waiter: 'Ask a waiter',
              limited: 'One seat fewer',
            })}
          />
          <NumberField
            label="Philosophers"
            value={n}
            min={2}
            max={7}
            onChange={setN}
          />
        </>
      }
      visual={(s) => <DiningTable p={problem} s={s} n={n} />}
      hint="Give every philosopher the left fork, then try to continue: all four deadlock conditions hold. Ordering the forks removes circular wait, the waiter removes hold and wait, and an empty seat keeps one philosopher able to finish."
    />
  );
}
