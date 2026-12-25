import { memo } from 'react';

/**
 * Original 16×16 icons drawn as text. One character is one pixel:
 * . empty, k outline, w light, g grey, b blue, m mint, y amber, r coral, v lavender, d dark fill, n brown
 */
const PALETTE: Record<string, string> = {
  k: '#0b1220',
  w: '#edf3fc',
  g: '#8ea3c4',
  b: '#5aa2f0',
  m: '#5fd1aa',
  y: '#f0c065',
  r: '#ee7f83',
  v: '#a994ee',
  d: '#2b3d5e',
  n: '#a8744a',
};

const ICONS: Record<string, string> = {
  guide: `
................
..kkkkk..kkkkk..
.kwwwwwkkwwwwwk.
.kwggwwwwwggwwk.
.kwwwwwkkwwwwwk.
.kwgggwkkwgggwk.
.kwwwwwkkwwwwwk.
.kwggwwkkwggwwk.
.kwwwwwkkwwwwwk.
.kwgggwkkwgggwk.
.kwwwwwkkwwyywk.
.kbbbbbkkbbyybk.
..kkkkkkkkkyyk..
..........kyyk..
..........kyk...
...........k....`,
  report: `
................
...k........k...
....k......k....
.....kkkkkk.....
....kddddddk....
....kdwddwdk....
.kk.kkkkkkkk.kk.
...kkrrkkrrkk...
...krrrkkrrrk...
.kkkrwrkkrrrkkk.
...krrrkkrrrk...
...krrrkkrkrk...
.kkkrkrkkrrrkkk.
....krrkkrrk....
.....kkkkkk.....
................`,
  scheduler: `
................
kkkkkkkkkkkkkkkk
kddddddddddddddk
kdbbbbdddddddddk
kdbbbbdddddddddk
kddddddddddddddk
kdddddmmmmmddddk
kdddddmmmmmddddk
kddddddddddddddk
kddddddddyyyyddk
kddddddddyyyyddk
kddddddddddddddk
kdrrdddddddddrdk
kddddddddddddddk
kkkkkkkkkkkkkkkk
................`,
  memory: `
................
..k.k.k..k.k.k..
..g.g.g..g.g.g..
.kkkkkkkkkkkkkk.
.kddddddddddddk.
.kdbbdmmdyyddrk.
.kdbbdmmdyyddrk.
.kddddddddddddk.
.kdmmdbbdddvvdk.
.kdmmdbbdddvvdk.
.kddddddddddddk.
.kkkkkkkkkkkkkk.
..g.g.g..g.g.g..
..k.k.k..k.k.k..
................
................`,
  sync: `
................
....kkkkkkk.....
...kbbbbbbbk....
..kbbkkkkkbbk...
..kbk.....kbk.k.
..kbk......k.krk
..kbk.......krrk
.kkkkk.....krrrk
krrrk.....kkkkk.
krrk.......kbk..
krk.k......kbk..
.k.kbk.....kbk..
...kbbkkkkkbbk..
....kbbbbbbbk...
.....kkkkkkk....
................`,
  deadlock: `
................
.....kkkkkk.....
....kggggggk....
...kggkkkkggk...
...kgk....kgk...
...kgk....kgk...
..kkkkkkkkkkkk..
..kyyyyyyyyyyk..
..kyyyykkyyyyk..
..kyyykkkkyyyk..
..kyyykkkkyyyk..
..kyyyykkyyyyk..
..kyyyykkyyyyk..
..kyyyyyyyyyyk..
..kkkkkkkkkkkk..
................`,
  disk: `
................
....kkkkkkkk....
..kkggggggggkk..
..kggggwwggggk..
.kgggggggggggdk.
.kggggkkkkgggdk.
.kgggkrrrrkggdk.
.kgwgkrkkrkgwgk.
.kgwgkrkkrkgwgk.
.kgggkrrrrkgggk.
.kggggkkkkggggk.
.kdggggggggkkkk.
..kdggggggkbbk..
..kkddggggkbk...
....kkkkkkkk....
................`,
  ipc: `
................
.kkkkkk.........
kbbbbbbk........
kbwwwwbk........
kbbbbbbkkkkk....
kbwwwbbkyyyyk...
kbbbbbbk...kyk..
.kkkkkk....kyk..
...kyk....kkkkkk
...kyk...kmmmmmm
....kyyyykmwwwwm
.....kkkkkmmmmmm
.........kmwwwmm
.........kmmmmmm
..........kkkkkk
................`,
  battle: `
................
.kk..........kk.
kwwk........kwwk
kwbwk......kwrwk
.kwbwk....kwrwk.
..kwbwk..kwrwk..
...kwbwkkwrwk...
....kwbwwrwk....
.....kwwwwk.....
.k...kwwwwk...k.
kyk.kwrwwbwk.kyk
.kykwrwkkwbwkyk.
..kyywk..kwyyk..
..kyyyk..kyyyk..
.kyk.kk..kk.kyk.
..k..........k..`,
  inspector: `
................
....kkkkkk......
...kwwwwwwk.....
..kwbbbbbbwk....
.kwbbmbbbbbwk...
.kwbmmmbbbbwk...
.kwbbmbbrbbwk...
.kwbbbbrrrbwk...
.kwbbbbbrbbwk...
..kwbbbbbbwk....
...kwwwwwwkk....
....kkkkkkkyk...
..........kyyk..
...........kyyk.
............kyk.
.............k..`,
  tasks: `
................
.kkkkkkkkkkkkkk.
.kddddddddddddk.
.kdmmdwwwwwwddk.
.kdmmdddddddddk.
.kddddddddddddk.
.kdbbdwwwwdddddk
.kdbbdddddddddk.
.kddddddddddddk.
.kdyydwwwwwwwdk.
.kdyydddddddddk.
.kddddddddddddk.
.kdrrdwwwdddddk.
.kdrrdddddddddk.
.kkkkkkkkkkkkkk.
................`,
  monitor: `
................
.kkkkkkkkkkkkkk.
.kddddddddddddk.
.kdddddddmddddk.
.kddddddmmdddk..
.kdddmddmdmddmk.
.kddmdmdmdmdmdk.
.kmmddmmdddmddk.
.kddddddddddddk.
.kbbdbbbdbbdbbk.
.kbbdbbbdbbdbbk.
.kkkkkkkkkkkkkk.
......kggk......
....kkggggkk....
....kkkkkkkk....
................`,
  terminal: `
................
.kkkkkkkkkkkkkk.
.kggggggggggggk.
.kkkkkkkkkkkkkk.
.kddddddddddddk.
.kdmddddddddddk.
.kddmdddddddddk.
.kdddmddddddddk.
.kddmdddddddddk.
.kdmddwwwwddddk.
.kddddddddddddk.
.kddddddddddddk.
.kddddddddddddk.
.kkkkkkkkkkkkkk.
................
................`,
  files: `
................
................
..kkkkk.........
.kyyyyyk........
.kyyyyyykkkkkk..
.kyyyyyyyyyyyyk.
.kkkkkkkkkkkkkk.
.kwyyyyyyyyyyyk.
.kyyyyyyyyyyyyk.
.kyyyyyyyyyyyyk.
.kyyyyyyyyyyyyk.
.kyyyyyyyyyyynk.
.kyyyyyyyyyynnk.
..kkkkkkkkkkkk..
................
................`,
  editor: `
................
...kkkkkkkk.....
..kwwwwwwwwk....
..kwggggggwkk...
..kwwwwwwwkrrk..
..kwggggwkrrk...
..kwwwwwkyyk....
..kwgggkyyk.....
..kwwwkyykk.....
..kwggkykwk.....
..kwwwkkwwk.....
..kwggggggwk....
..kwwwwwwwwk....
..kwgggwwwwk....
...kkkkkkkk.....
................`,
  calculator: `
................
..kkkkkkkkkkkk..
..kggggggggggk..
..kgmmmmmmmmgk..
..kgmmmmmkkmgk..
..kggggggggggk..
..kgwwgwwgbbgk..
..kgwwgwwgbbgk..
..kggggggggggk..
..kgwwgwwgbbgk..
..kgwwgwwgbbgk..
..kggggggggggk..
..kgwwgwwgyygk..
..kgwwgwwgyygk..
..kkkkkkkkkkkk..
................`,
  exam: `
................
.....kkkkkk.....
..kkkkggggkkkk..
..kwwkkkkkkwwk..
..kwwwwwwwwwwk..
..kwmkwwggggwk..
..kwkmwwwwwwwk..
..kwwwwwwwwwwk..
..kwmkwwgggwwk..
..kwkmwwwwwwwk..
..kwwwwwwwwwwk..
..kwrwwwggggwk..
..kwwrwwwwwwwk..
..kwwwwwwwwwwk..
..kkkkkkkkkkkk..
................`,
  challenges: `
................
...kkkkkkkkkk...
.kkkyyyyyyyykkk.
.kykyywyyyyykyk.
.kykyywyyyyykyk.
.kykyywyyyyykyk.
..kkkyyyyyykkk..
....kyyyyyyk....
.....kyyyyk.....
......kyyk......
......kyyk......
......kyyk......
....kkkkkkkk....
....knnnnnnk....
....kkkkkkkk....
................`,
  settings: `
................
......kkkk......
.....kggggk.....
..kk.kggggk.kk..
.kggkkggggkkggk.
.kggggggggggggk.
..kgggkkkkgggk..
.kkggkddddkggkk.
kggggkddddkggggk
kggggkddddkggggk
.kkggkddddkggkk.
..kgggkkkkgggk..
.kggggggggggggk.
.kggkkggggkkggk.
..kk.kggggk.kk..
......kkkk......`,
  file: `
................
...kkkkkkk......
..kwwwwwwkk.....
..kwwwwwwkwk....
..kwggggwkkkk...
..kwwwwwwwwwk...
..kwggggggwwk...
..kwwwwwwwwwk...
..kwgggggggwk...
..kwwwwwwwwwk...
..kwggggwwwwk...
..kwwwwwwwwwk...
..kwgggggwwwk...
..kwwwwwwwwwk...
...kkkkkkkkk....
................`,
};

/** Rows of equal colour become one rect, which keeps the DOM small. */
function rects(name: string) {
  const out: { x: number; y: number; w: number; c: string }[] = [];
  (ICONS[name] ?? ICONS.file)
    .trim()
    .split('\n')
    .forEach((row, y) => {
      for (let x = 0; x < 16;) {
        const c = row[x];
        let w = 1;
        while (x + w < 16 && row[x + w] === c) w++;
        if (c && c !== '.') out.push({ x, y, w, c });
        x += w;
      }
    });
  return out;
}
const cache = new Map<string, ReturnType<typeof rects>>();

export const PixelIcon = memo(function PixelIcon({ name, size = 32 }: { name: string; size?: number }) {
  let r = cache.get(name);
  if (!r) cache.set(name, (r = rects(name)));
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {r.map((p, i) => (
        <rect key={i} x={p.x} y={p.y} width={p.w} height={1} fill={PALETTE[p.c]} />
      ))}
    </svg>
  );
});

/** Four tiles, one lifted: the desktop raised to show the machine below. */
export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      role="img"
      aria-label="MOSAIC OS"
    >
      <rect x="1" y="1" width="6" height="6" fill="#5aa2f0" />
      <rect x="1" y="9" width="6" height="6" fill="#5fd1aa" />
      <rect x="9" y="9" width="6" height="6" fill="#a994ee" />
      <rect x="9" y="4" width="6" height="3" fill="#1a2740" />
      <rect x="10" y="4" width="1" height="1" fill="#f0c065" />
      <rect x="12" y="5" width="2" height="1" fill="#5fd1aa" />
      <rect x="10" y="0" width="6" height="4" fill="#f0c065" />
      <rect x="10" y="3" width="6" height="1" fill="#c4913a" />
    </svg>
  );
}
