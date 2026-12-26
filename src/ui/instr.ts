import { plural } from '../kernel/core/text';
import type { Instr } from '../kernel/core/types';

/** An instruction as a line of assembly-like text. */
export function instrText(i: Instr | undefined): string {
  if (!i) return 'end of program';
  switch (i.op) {
    case 'COMPUTE':
      return `compute ${i.ms} ms`;
    case 'MEM':
      return `${i.write ? 'store' : 'load'} [${i.addr}]`;
    case 'IO':
      return `${i.device ?? 'io'} request, ${i.ms} ms`;
    case 'DISK':
      return `disk ${i.write ? 'write' : 'read'}, cylinder ${i.cylinder}`;
    case 'SLEEP':
      return `sleep(${i.ms})`;
    case 'READ_SHARED':
      return `${i.reg} = ${i.name}`;
    case 'WRITE_SHARED':
      return `${i.name} = ${i.reg}`;
    case 'ADD':
      return `${i.reg} = ${i.reg} ${i.value < 0 ? '−' : '+'} ${Math.abs(i.value)}`;
    case 'ACQUIRE':
      return `lock(${i.name})`;
    case 'RELEASE':
      return `unlock(${i.name})`;
    case 'WAIT':
      return `wait(${i.name})`;
    case 'SIGNAL':
      return `signal(${i.name})`;
    case 'ALLOCATE':
      return `allocate(${plural(i.pages, 'page')})`;
    case 'FREE':
      return `free(${plural(i.pages, 'page')})`;
    case 'FORK':
      return 'fork()';
    case 'EXEC':
      return `exec(${i.name})`;
    case 'WAIT_CHILD':
      return 'wait()';
    case 'SEND':
      return `send(${i.channel}, "${i.data}")${i.nonblocking ? ' non-blocking' : ''}`;
    case 'RECV':
      return `recv(${i.channel})${i.nonblocking ? ' non-blocking' : ''}`;
    case 'OPEN':
      return `open("${i.path}")`;
    case 'READ':
      return 'read(fd)';
    case 'WRITE':
      return `write(fd, ${plural(i.content.length, 'character')})`;
    case 'CLOSE':
      return 'close(fd)';
    case 'YIELD':
      return 'yield()';
    case 'WAIT_INPUT':
      return 'read(stdin)';
    case 'EXIT':
      return `exit(${i.code ?? 0})`;
  }
}
