/**
 * Recursive-descent evaluator for arithmetic. Grammar:
 *   expr   := term (('+' | '-') term)*
 *   term   := unary (('*' | '/' | '%') unary)*
 *   unary  := ('-' | '+') unary | power
 *   power  := atom ('^' unary)?          right associative, binds tighter than unary minus
 *   atom   := number | constant | function '(' expr ')' | '(' expr ')'
 */
const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  log2: Math.log2,
  log10: Math.log10,
  ln: Math.log,
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

export function evaluate(input: string): number {
  if (input.length > 200) throw new Error('Expression too long');
  const src = input.replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-');
  const tokens: string[] = src.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z]+\d*|[-+*/%^()]|\S/gi) ?? [];
  let i = 0;
  const eat = (t: string) => {
    if (tokens[i] !== t) return false;
    i++;
    return true;
  };
  const expr = (): number => {
    let v = term();
    for (;;) {
      if (eat('+')) v += term();
      else if (eat('-')) v -= term();
      else return v;
    }
  };
  const term = (): number => {
    let v = unary();
    for (;;) {
      if (eat('*')) v *= unary();
      else if (eat('/')) {
        const d = unary();
        if (d === 0) throw new Error('Division by zero');
        v /= d;
      } else if (eat('%')) {
        const d = unary();
        if (d === 0) throw new Error('Division by zero');
        v %= d;
      } else return v;
    }
  };
  const unary = (): number => (eat('-') ? -unary() : eat('+') ? unary() : power());
  const power = (): number => {
    const b = atom();
    return eat('^') ? b ** unary() : b;
  };
  const atom = (): number => {
    const t = tokens[i++];
    if (t === undefined) throw new Error('Unexpected end');
    if (/^[\d.]/.test(t)) return Number(t);
    if (t === '(') {
      const v = expr();
      if (!eat(')')) throw new Error('Missing )');
      return v;
    }
    const name = t.toLowerCase();
    if (Object.hasOwn(FUNCTIONS, name)) {
      if (!eat('(')) throw new Error(`${name} needs ( )`);
      const v = expr();
      if (!eat(')')) throw new Error('Missing )');
      return FUNCTIONS[name](v);
    }
    if (Object.hasOwn(CONSTANTS, name)) return CONSTANTS[name];
    throw new Error(`Unexpected "${t}"`);
  };
  if (!tokens.length) throw new Error('Empty expression');
  const v = expr();
  if (i < tokens.length) throw new Error(`Unexpected "${tokens[i]}"`);
  if (!Number.isFinite(v)) throw new Error('Result is not a finite number');
  return v;
}
