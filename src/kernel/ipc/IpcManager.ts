import type { Kernel } from '../core/Kernel';
import type { Channel, Thread, Tid } from '../core/types';

export class IpcManager {
  constructor(private readonly k: Kernel) {}

  channel(name: string, capacity = 4): Channel {
    const { channels } = this.k.s;
    let c = channels.get(name);
    if (!c)
      channels.set(
        name,
        (c = {
          name,
          capacity,
          buffer: [],
          senders: [],
          receivers: [],
          sent: 0,
        }),
      );
    return c;
  }

  // true if the sender keeps running. Capacity 0 is a rendezvous.
  send(t: Thread, name: string, data: string, nonblocking: boolean): boolean {
    const c = this.channel(name);
    const receiver = c.receivers.shift();
    if (receiver !== undefined) {
      this.sent(t, c, data);
      this.deliver(this.k.thread(receiver), c, { from: t.pid, data });
      t.regs.sent = 1;
      this.k.procs.wake(receiver, `message arrived on ${name}`);
      return true;
    }
    if (c.buffer.length < c.capacity) {
      c.buffer.push({ from: t.pid, data });
      this.sent(t, c, data);
      t.regs.sent = 1;
      return true;
    }
    if (nonblocking) {
      t.regs.sent = 0; // EAGAIN
      return true;
    }
    c.senders.push({ tid: t.tid, data });
    this.k.procs.block(
      t,
      { reason: 'send', target: name },
      `channel ${name} is full (${c.capacity})`,
    );
    return false;
  }

  receive(t: Thread, name: string, nonblocking: boolean): boolean {
    const c = this.channel(name);
    const sender = c.senders.shift();
    const msg = c.buffer.shift();
    if (sender) {
      // a slot is free (or rendezvous), so the blocked sender goes next
      const st = this.k.thread(sender.tid);
      this.sent(st, c, sender.data);
      const moved = { from: st.pid, data: sender.data };
      if (msg) c.buffer.push(moved);
      st.regs.sent = 1;
      this.k.procs.wake(sender.tid, `space opened on ${name}`);
      this.deliver(t, c, msg ?? moved);
      return true;
    }
    if (msg) {
      this.deliver(t, c, msg);
      return true;
    }
    if (nonblocking) {
      t.regs.msg = '';
      return true;
    }
    c.receivers.push(t.tid);
    this.k.procs.block(
      t,
      { reason: 'receive', target: name },
      `channel ${name} is empty`,
    );
    return false;
  }

  private sent(t: Thread, c: Channel, data: string): void {
    c.sent++;
    this.k.s.counters.messages++;
    this.k.emit(
      'MESSAGE_SENT',
      `${this.k.procs.tlabel(t)} → ${c.name}: "${data}"`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: c.name,
        data: { data, buffered: c.buffer.length, capacity: c.capacity },
      },
    );
  }

  private deliver(
    t: Thread,
    c: Channel,
    m: { from: number; data: string },
  ): void {
    t.regs.msg = m.data;
    this.k.emit(
      'MESSAGE_RECEIVED',
      `${this.k.procs.tlabel(t)} ← ${c.name}: "${m.data}"`,
      {
        pid: t.pid,
        tid: t.tid,
        resource: c.name,
        data: { data: m.data, from: m.from, buffered: c.buffer.length },
      },
    );
  }

  forget(tid: Tid): void {
    for (const c of this.k.s.channels.values()) {
      c.senders = c.senders.filter((x) => x.tid !== tid);
      c.receivers = c.receivers.filter((x) => x !== tid);
    }
  }
}
