import { PART1 } from './part1';
import { PART2 } from './part2';
import { PART3 } from './part3';
import type { Lab } from './types';

export type { Lab, LabTool } from './types';
export const GUIDED_LABS: Lab[] = [...PART1, ...PART2, ...PART3];
