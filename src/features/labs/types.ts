import type { LabId as SyncId } from '../../apps/sync/SyncLab';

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
  setup: string;
  steps: string[];
  // holds() re-checks the claim, the tests call it
  output: { text: string; holds?: () => boolean }[];
  explanation: string;
  mistakes: string[];
  viva: [question: string, answer: string][];
  exercise: string;
  code: { lang: 'c' | 'python'; text: string };
}
