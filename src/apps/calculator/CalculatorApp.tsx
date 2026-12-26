import { useState } from 'react';
import type { AppProps } from '../../desktop/registry';
import { evaluate } from '../../utils/calculator';

const KEYS = [
  'C',
  '(',
  ')',
  '⌫',
  '7',
  '8',
  '9',
  '÷',
  '4',
  '5',
  '6',
  '×',
  '1',
  '2',
  '3',
  '−',
  '0',
  '.',
  '^',
  '+',
];

export default function CalculatorApp({ act }: AppProps) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<{
    value: string;
    error?: boolean;
  } | null>(null);
  const [tape, setTape] = useState<string[]>([]);
  const equals = () => {
    if (!text.trim()) return;
    try {
      const v = evaluate(text);
      const value = String(Number(v.toPrecision(12)));
      act(`calculate ${text}`, [{ op: 'COMPUTE', ms: 1 }]);
      setResult({ value });
      setTape((t) => [...t, `${text} = ${value}`].slice(-20));
      setText(value.replace('-', '−'));
    } catch (e) {
      setResult({ value: (e as Error).message, error: true });
    }
  };
  // after "=" a digit starts over, but an operator continues with the result
  const add = (k: string) => {
    const again = result !== null && !result.error && /^[\d.(]$/.test(k);
    setResult(null);
    setText(again ? k : text + k);
  };
  const press = (k: string) => {
    if (k !== 'C' && k !== '⌫') return add(k);
    setResult(null);
    setText(k === 'C' ? '' : text.slice(0, -1));
  };
  return (
    <div className="calc">
      <div
        className="calc-tape mono small"
        role="group"
        aria-label="Previous results"
      >
        {[...tape].reverse().map((t, i) => (
          <div key={tape.length - i}>{t}</div>
        ))}
      </div>
      <input
        className="input mono calc-in"
        aria-label="Expression"
        value={text}
        spellCheck={false}
        onChange={(e) => {
          const next = e.target.value;
          if (next.length === text.length + 1 && next.startsWith(text))
            return add(next.slice(-1));
          setText(next);
          setResult(null);
        }}
        onKeyDown={(e) => e.key === 'Enter' && equals()}
        placeholder="2 × (3 + 4)"
      />
      <div
        className={`calc-out mono ${result?.error ? 'bad-text' : ''}`}
        role="status"
      >
        {result ? (result.error ? result.value : `= ${result.value}`) : ''}
      </div>
      <div className="calc-keys">
        {KEYS.map((k) => (
          <button
            key={k}
            type="button"
            className="btn"
            aria-label={
              {
                '⌫': 'Backspace',
                '÷': 'Divide',
                '×': 'Multiply',
                '−': 'Minus',
                '^': 'Power',
                C: 'Clear',
              }[k]
            }
            onClick={() => press(k)}
          >
            {k}
          </button>
        ))}
        <button type="button" className="btn primary wide" onClick={equals}>
          =
        </button>
      </div>
    </div>
  );
}
