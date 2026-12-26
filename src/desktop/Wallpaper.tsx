import { useEffect, useRef } from 'react';
import type { Prefs } from '../storage/schemas';
import { paintScene } from './scene';

const ROWS = 200;

export function Wallpaper({
  theme,
  animated,
}: {
  theme: Prefs['theme'];
  animated: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let t = 0;
    const paint = () => {
      clearInterval(timer);
      const { clientWidth, clientHeight } = canvas;
      if (!clientWidth || !clientHeight) return;
      const h = ROWS;
      const w = Math.max(120, Math.ceil((clientWidth / clientHeight) * h));
      canvas.width = w;
      canvas.height = h;
      const scene = paintScene(theme, w, h);
      const frame = () => {
        ctx.putImageData(scene.base, 0, 0);
        scene.animate(ctx, t++);
      };
      frame();
      if (animated) timer = setInterval(() => !document.hidden && frame(), 250);
    };
    paint();
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(() => {
      clearTimeout(debounce);
      debounce = setTimeout(paint, 120);
    });
    observer.observe(canvas);
    return () => {
      clearInterval(timer);
      clearTimeout(debounce);
      observer.disconnect();
    };
  }, [theme, animated]);
  return <canvas ref={ref} className="wallpaper" aria-hidden="true" />;
}
