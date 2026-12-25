export type Matrix = number[][];

export interface BankerState {
  available: number[];
  allocation: Matrix;
  max: Matrix;
}

export interface SafetyStep {
  process: number;
  need: number[];
  workBefore: number[];
  released: number[];
  workAfter: number[];
  finish: boolean[];
  /** Every process that could have run at this point. */
  eligible: number[];
}

export interface SafetyResult {
  safe: boolean;
  sequence: number[];
  steps: SafetyStep[];
  work: number[];
  finish: boolean[];
  /** Processes that cannot be guaranteed to finish. */
  stuck: number[];
}

const leq = (a: number[], b: number[]) => a.every((x, i) => x <= b[i]);
const add = (a: number[], b: number[]) => a.map((x, i) => x + b[i]);
const sub = (a: number[], b: number[]) => a.map((x, i) => x - b[i]);

export function computeNeed(s: BankerState): Matrix {
  return s.max.map((row, i) => sub(row, s.allocation[i]));
}

/** Resources in existence: available plus everything allocated. */
export function totals(s: BankerState): number[] {
  return s.allocation.reduce(add, s.available);
}

/** Throws with a message fit for the user when the input is not a legal state. */
export function validateBanker(s: BankerState): void {
  const m = s.available.length;
  const n = s.allocation.length;
  if (m < 1) throw new Error('At least one resource type is required');
  if (n < 1) throw new Error('At least one process is required');
  if (n > 12 || m > 8) throw new Error('At most 12 processes and 8 resource types');
  if (s.max.length !== n) throw new Error(`Max has ${s.max.length} rows but Allocation has ${n}`);
  const row = (name: string, r: number[]) => {
    if (r.length !== m) throw new Error(`${name} must have ${m} entries, one per resource type`);
    if (r.some((x) => !Number.isInteger(x) || x < 0))
      throw new Error(`${name} must contain non-negative integers`);
  };
  row('Available', s.available);
  for (let i = 0; i < n; i++) {
    row(`Allocation of P${i}`, s.allocation[i]);
    row(`Max of P${i}`, s.max[i]);
    s.allocation[i].forEach((a, j) => {
      if (a > s.max[i][j])
        throw new Error(`P${i} holds ${a} of R${j} but declared a maximum of ${s.max[i][j]}`);
    });
  }
  const total = totals(s);
  s.max.forEach((r, i) =>
    r.forEach((x, j) => {
      if (x > total[j]) throw new Error(`P${i} may demand ${x} of R${j}, but only ${total[j]} exist`);
    }),
  );
}

/** Safety algorithm. Scans processes in index order from the start after each success. O(m n^2). */
export function checkSafety(s: BankerState): SafetyResult {
  validateBanker(s);
  const need = computeNeed(s);
  const finish = need.map(() => false);
  let work = [...s.available];
  const steps: SafetyStep[] = [];
  for (;;) {
    const eligible = need.flatMap((r, i) => (!finish[i] && leq(r, work) ? [i] : []));
    if (!eligible.length) break;
    const process = eligible[0];
    const workBefore = work;
    work = add(work, s.allocation[process]);
    finish[process] = true;
    steps.push({
      process,
      need: need[process],
      workBefore,
      released: s.allocation[process],
      workAfter: work,
      finish: [...finish],
      eligible,
    });
  }
  const stuck = finish.flatMap((f, i) => (f ? [] : [i]));
  return { safe: stuck.length === 0, sequence: steps.map((x) => x.process), steps, work, finish, stuck };
}

export type SequenceCheck = { valid: true } | { valid: false; position: number; reason: string };

/** Is this particular ordering safe? Any valid ordering counts, not only the one checkSafety finds. */
export function validateSequence(s: BankerState, seq: number[]): SequenceCheck {
  const need = computeNeed(s);
  if (new Set(seq).size !== seq.length || seq.length !== need.length || seq.some((p) => !(p in need)))
    return {
      valid: false,
      position: 0,
      reason: `The sequence must list each of the ${need.length} processes exactly once`,
    };
  let work = [...s.available];
  for (let i = 0; i < seq.length; i++) {
    const p = seq[i];
    const j = need[p].findIndex((x, r) => x > work[r]);
    if (j >= 0)
      return {
        valid: false,
        position: i,
        reason: `P${p} needs ${need[p][j]} of R${j}, but only ${work[j]} would be free at that point`,
      };
    work = add(work, s.allocation[p]);
  }
  return { valid: true };
}

/** All safe sequences, up to `limit`, for small systems. `truncated` tells whether more may exist. */
export function safeSequences(s: BankerState, limit = 200): { sequences: number[][]; truncated: boolean } {
  validateBanker(s);
  const need = computeNeed(s);
  const sequences: number[][] = [];
  let truncated = false;
  let budget = 50_000;
  const go = (work: number[], seq: number[], left: number[]) => {
    if (sequences.length >= limit || budget-- <= 0) {
      truncated = true;
      return;
    }
    if (!left.length) return void sequences.push(seq);
    for (const p of left)
      if (leq(need[p], work))
        go(
          add(work, s.allocation[p]),
          [...seq, p],
          left.filter((x) => x !== p),
        );
  };
  go(
    s.available,
    [],
    need.map((_, i) => i),
  );
  return { sequences, truncated };
}

export type RequestVerdict =
  | { kind: 'exceeds-max'; message: string }
  | { kind: 'must-wait'; message: string }
  | { kind: 'unsafe'; message: string; state: BankerState; safety: SafetyResult }
  | { kind: 'granted'; message: string; state: BankerState; safety: SafetyResult };

/** Resource-request algorithm. `state` in the verdict is the state after pretending to grant. */
export function requestResources(s: BankerState, process: number, request: number[]): RequestVerdict {
  validateBanker(s);
  if (!(process in s.allocation)) throw new Error(`There is no process P${process}`);
  if (request.length !== s.available.length || request.some((x) => !Number.isInteger(x) || x < 0))
    throw new Error('The request must list a non-negative integer per resource type');
  const need = computeNeed(s)[process];
  const over = request.findIndex((x, j) => x > need[j]);
  if (over >= 0)
    return {
      kind: 'exceeds-max',
      message: `P${process} asks for ${request[over]} of R${over}, but its remaining declared need is ${need[over]}. This is an error, not a reason to wait.`,
    };
  const short = request.findIndex((x, j) => x > s.available[j]);
  if (short >= 0)
    return {
      kind: 'must-wait',
      message: `P${process} asks for ${request[short]} of R${short}, but only ${s.available[short]} are available. P${process} waits.`,
    };
  const state: BankerState = {
    available: sub(s.available, request),
    allocation: s.allocation.map((r, i) => (i === process ? add(r, request) : [...r])),
    max: s.max,
  };
  const safety = checkSafety(state);
  return safety.safe
    ? {
        kind: 'granted',
        state,
        safety,
        message: `Granting leaves the system safe: ${safety.sequence.map((p) => `P${p}`).join(' → ')} can all finish.`,
      }
    : {
        kind: 'unsafe',
        state,
        safety,
        message: `Granting would leave ${safety.stuck.map((p) => `P${p}`).join(', ')} without a guaranteed way to finish. The state would be unsafe, which is not yet a deadlock, so P${process} waits.`,
      };
}
