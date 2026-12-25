import type { LabId as SyncId } from '../../apps/sync/SyncLab';

/** Which interactive tool a lab embeds. */
export type LabTool =
  | { type: 'scenario'; id: string }
  | { type: 'sync'; lab: SyncId }
  | { type: 'cpu' }
  | { type: 'memory'; tab: 'contiguous' | 'replacement' }
  | { type: 'deadlock'; tab: 'graph' | 'banker' | 'prevention' }
  | { type: 'disk'; tab: 'disk' | 'files' };

export interface Lab {
  no: string;
  title: string;
  aim: string;
  prerequisites: string[];
  theory: string[];
  algorithm: string[];
  pseudocode: string;
  tools: LabTool[];
  /** How to configure the simulation, then what to do step by step. */
  setup: string;
  steps: string[];
  /** What the student should see. `holds` re-derives the claim from the engine; the tests call it. */
  output: { text: string; holds?: () => boolean }[];
  explanation: string;
  mistakes: string[];
  viva: [question: string, answer: string][];
  exercise: string;
  code: { lang: 'c' | 'python'; text: string };
}
