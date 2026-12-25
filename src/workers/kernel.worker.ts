import { KernelHost } from './KernelHost';
import type { HostRequest } from './protocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const host = new KernelHost((m) => scope.postMessage(m));

scope.onmessage = (e: MessageEvent<HostRequest>) => host.handle(e.data);
setInterval(() => host.tick(), 33);
