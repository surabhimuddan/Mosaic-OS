export interface TransferModel {
  /** Device time to produce one unit, in microseconds. */
  deviceUs: number;
  units: number;
  /** CPU time per status check. */
  pollUs: number;
  /** Gap between checks; 0 is a busy-wait loop. */
  pollIntervalUs: number;
  /** CPU time to take and return from one interrupt. */
  interruptUs: number;
}

export interface TransferCost {
  elapsedUs: number;
  cpuUs: number;
  /** Share of the elapsed time the CPU spends on this device. */
  cpuShare: number;
  events: number;
  /** Mean delay between data ready and the CPU noticing. */
  latencyUs: number;
}

/**
 * Cost of moving `units` items under polling and under interrupts, by direct simulation of the poll
 * loop. The device starts the next unit when the CPU has collected the previous one.
 */
export function compareTransfer(m: TransferModel): { polling: TransferCost; interrupts: TransferCost } {
  if (
    m.units < 1 ||
    m.units > 10000 ||
    m.deviceUs < 1 ||
    m.pollUs <= 0 ||
    m.pollIntervalUs < 0 ||
    m.interruptUs < 0
  )
    throw new Error('Invalid device model');
  let t = 0;
  let cpu = 0;
  let polls = 0;
  let late = 0;
  for (let u = 0; u < m.units; u++) {
    const ready = t + m.deviceUs;
    // Checks end at t+poll, then every poll+interval; the first that ends at or after `ready` succeeds.
    const period = m.pollUs + m.pollIntervalUs;
    const n = Math.max(1, Math.ceil((ready - t - m.pollUs) / period) + 1);
    const seen = t + m.pollUs + (n - 1) * period;
    polls += n;
    cpu += n * m.pollUs;
    late += seen - ready;
    t = seen;
  }
  const intElapsed = m.units * (m.deviceUs + m.interruptUs);
  return {
    polling: { elapsedUs: t, cpuUs: cpu, cpuShare: cpu / t, events: polls, latencyUs: late / m.units },
    interrupts: {
      elapsedUs: intElapsed,
      cpuUs: m.units * m.interruptUs,
      cpuShare: (m.units * m.interruptUs) / intElapsed,
      events: m.units,
      latencyUs: m.interruptUs,
    },
  };
}
