export interface TransferModel {
  // time per unit, µs
  deviceUs: number;
  units: number;
  // cpu time per check
  pollUs: number;
  // gap between checks, 0 = busy waiting
  pollIntervalUs: number;
  // cpu time per interrupt
  interruptUs: number;
}

export interface TransferCost {
  elapsedUs: number;
  cpuUs: number;
  cpuShare: number;
  events: number;
  // mean delay until the cpu notices
  latencyUs: number;
}

// the device starts the next unit once the cpu has collected the last one
export function compareTransfer(m: TransferModel): {
  polling: TransferCost;
  interrupts: TransferCost;
} {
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
    // checks end at t+poll, then every poll+interval. The first one at or after
    // `ready` succeeds.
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
    polling: {
      elapsedUs: t,
      cpuUs: cpu,
      cpuShare: cpu / t,
      events: polls,
      latencyUs: late / m.units,
    },
    interrupts: {
      elapsedUs: intElapsed,
      cpuUs: m.units * m.interruptUs,
      cpuShare: (m.units * m.interruptUs) / intElapsed,
      events: m.units,
      latencyUs: m.interruptUs,
    },
  };
}
