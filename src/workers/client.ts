import { KernelHost } from './KernelHost';
import type {
  HostApi,
  HostMessage,
  HostMethod,
  HostRequest,
  HostUpdate,
} from './protocol';

interface Transport {
  send: (r: HostRequest) => void;
  close: () => void;
}

// falls back to this thread when there are no workers (tests)
function connect(
  receive: (m: HostMessage) => void,
  fail: (message: string) => void,
): Transport {
  if (typeof Worker === 'undefined') {
    const host = new KernelHost((m) => {
      const copy = structuredClone(m);
      queueMicrotask(() => receive(copy));
    });
    const timer = setInterval(() => host.tick(), 33);
    return {
      send: (r) => host.handle(structuredClone(r)),
      close: () => clearInterval(timer),
    };
  }
  const w = new Worker(new URL('./kernel.worker.ts', import.meta.url), {
    type: 'module',
    name: 'mosaic-kernel',
  });
  w.onmessage = (e: MessageEvent<HostMessage>) => receive(e.data);
  w.onerror = (e) => fail(e.message || 'the kernel worker could not start');
  return { send: (r) => w.postMessage(r), close: () => w.terminate() };
}

export class KernelClient {
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (v: never) => void; reject: (e: Error) => void }
  >();
  private transport: Transport;

  constructor(
    onUpdate: (u: HostUpdate) => void,
    onFailure: (message: string) => void,
  ) {
    this.transport = connect(
      (m) => {
        if (m.kind === 'update') return onUpdate(m);
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.ok) p?.resolve(m.value as never);
        else p?.reject(new Error(m.error));
      },
      (message) => {
        for (const p of this.pending.values()) p.reject(new Error(message));
        this.pending.clear();
        onFailure(message);
      },
    );
  }

  call<M extends HostMethod>(
    method: M,
    args: HostApi[M]['args'],
  ): Promise<HostApi[M]['result']> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: never) => void, reject });
      this.transport.send({ id, method, args } as HostRequest);
    });
  }

  close(): void {
    this.transport.close();
  }
}
