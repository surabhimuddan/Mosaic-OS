import { download } from './format';

const PROPS = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'text-anchor',
];

// css variables don't exist outside the page, so resolve them first
function standalone(svg: SVGSVGElement): {
  text: string;
  w: number;
  h: number;
} {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const from = [svg, ...svg.querySelectorAll('*')];
  const to = [copy, ...copy.querySelectorAll('*')];
  from.forEach((el, i) => {
    const css = getComputedStyle(el);
    for (const p of PROPS) to[i].setAttribute(p, css.getPropertyValue(p));
    to[i].removeAttribute('class');
    to[i].removeAttribute('style');
  });
  const w = Number(svg.getAttribute('width'));
  const h = Number(svg.getAttribute('height'));
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('width', String(w));
  bg.setAttribute('height', String(h));
  bg.setAttribute(
    'fill',
    getComputedStyle(document.documentElement)
      .getPropertyValue('--window')
      .trim(),
  );
  copy.insertBefore(bg, copy.firstChild);
  return { text: new XMLSerializer().serializeToString(copy), w, h };
}

export async function exportChart(
  svg: SVGSVGElement,
  name: string,
  format: 'svg' | 'png',
): Promise<void> {
  const { text, w, h } = standalone(svg);
  if (format === 'svg') return download(`${name}.svg`, text, 'image/svg+xml');
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  await img.decode();
  const scale = Math.min(2, 8000 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((r) =>
    canvas.toBlob(r, 'image/png'),
  );
  if (blob) download(`${name}.png`, blob, 'image/png');
}
