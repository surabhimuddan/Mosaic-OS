/** Editable integer matrix with row and column headings. Cells accept digits only. */
export function Matrix({
  title,
  rows,
  cols,
  value,
  onChange,
  highlight,
  max = 99,
}: {
  title: string;
  rows: string[];
  cols: string[];
  value: number[][];
  onChange?: (m: number[][]) => void;
  highlight?: (r: number) => 'good' | 'bad' | 'on' | undefined;
  max?: number;
}) {
  const set = (r: number, c: number, text: string) => {
    const n = Math.min(max, Number(text.replace(/\D/g, '').slice(0, 4) || 0));
    onChange?.(value.map((row, i) => (i === r ? row.map((x, j) => (j === c ? n : x)) : row)));
  };
  return (
    <div className="matrix">
      <table>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th />
            {cols.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {value.map((row, r) => (
            <tr key={r} className={highlight?.(r) ?? ''}>
              <th scope="row">{rows[r]}</th>
              {row.map((x, c) => (
                <td key={c}>
                  {onChange ? (
                    <input
                      className="input"
                      inputMode="numeric"
                      aria-label={`${title} ${rows[r]} ${cols[c]}`}
                      value={x}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => set(r, c, e.target.value)}
                    />
                  ) : (
                    x
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
