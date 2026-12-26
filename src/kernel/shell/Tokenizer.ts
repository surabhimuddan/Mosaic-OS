/**
 * Split a command line into words, honouring single and double quotes. No expansion of any kind. An
 * unquoted `>` ends the command: what follows it is the file its output goes to.
 */
export function tokenize(line: string): { words: string[]; redirect: string[] | null } {
  const words: string[] = [];
  let redirect: string[] | null = null;
  let out = words;
  let cur = '';
  let quote: string | null = null;
  let started = false;
  for (const c of line) {
    if (quote) {
      if (c === quote) quote = null;
      else cur += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      started = true;
    } else if (/\s/.test(c)) {
      if (started || cur) out.push(cur);
      cur = '';
      started = false;
    } else if (c === '>') {
      if (redirect) throw new Error('only one > is possible');
      if (started || cur) out.push(cur);
      cur = '';
      started = false;
      out = redirect = [];
    } else cur += c;
  }
  if (quote) throw new Error(`missing closing ${quote}`);
  if (started || cur) out.push(cur);
  return { words, redirect };
}

export interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | true>;
}

/** "a --burst 12 --io -r" → positional [a], flags {burst: "12", io: true, r: true}. */
export function parseArgs(words: string[], booleans: readonly string[] = []): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < words.length; i++) {
    const m = /^--?([a-zA-Z][\w-]*)$/.exec(words[i]);
    if (!m) positional.push(words[i]);
    else if (booleans.includes(m[1]) || i + 1 >= words.length || /^--?[a-zA-Z]/.test(words[i + 1]))
      flags[m[1]] = true;
    else flags[m[1]] = words[++i];
  }
  return { positional, flags };
}
