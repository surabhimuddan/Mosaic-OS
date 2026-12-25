import { create } from 'zustand';
import { appById } from '../desktop/registry';

export interface Win {
  id: string;
  app: string;
  title: string;
  pid: number | null;
  params: Record<string, string>;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized: boolean;
  maximized: boolean;
}

export interface Area {
  w: number;
  h: number;
}

interface WindowStore {
  windows: Win[];
  /** Size of the desktop area windows live in. */
  area: Area;
}

export const useWindows = create<WindowStore>(() => ({ windows: [], area: { w: 1280, h: 680 } }));

export const MIN_W = 300;
export const MIN_H = 220;
let counter = 0;
let topZ = 10;

const patch = (id: string, f: (w: Win) => Partial<Win>) =>
  useWindows.setState((s) => ({ windows: s.windows.map((w) => (w.id === id ? { ...w, ...f(w) } : w)) }));

export const focused = (windows: Win[]): Win | null =>
  windows.reduce<Win | null>((a, w) => (!w.minimized && (!a || w.z > a.z) ? w : a), null);

/** Keep the title bar reachable, whatever the browser window does. */
export function clampWindow(w: Pick<Win, 'x' | 'y' | 'w' | 'h'>, area: Area) {
  const width = Math.min(w.w, area.w);
  const height = Math.min(w.h, area.h);
  return {
    w: width,
    h: height,
    x: Math.max(80 - width, Math.min(w.x, area.w - 80)),
    y: Math.max(0, Math.min(w.y, area.h - 36)),
  };
}

export function addWindow(appId: string, params: Record<string, string>): Win {
  const app = appById(appId);
  const { area, windows } = useWindows.getState();
  const n = windows.length % 7;
  const w = Math.min(app.size[0], area.w - 24);
  const h = Math.min(app.size[1], area.h - 24);
  const win: Win = {
    id: `w${++counter}`,
    app: appId,
    title: app.title,
    pid: null,
    params,
    w,
    h,
    x: Math.max(8, Math.min(Math.round((area.w - w) / 2) + (n - 2) * 26, area.w - w - 8)),
    y: Math.max(8, Math.min(Math.round((area.h - h) / 3) + n * 22, area.h - h - 8)),
    z: ++topZ,
    minimized: false,
    maximized: false,
  };
  useWindows.setState((s) => ({ windows: [...s.windows, win] }));
  return win;
}

export const focusWindow = (id: string) => {
  const w = useWindows.getState().windows.find((x) => x.id === id);
  if (w && (w.minimized || w.z !== topZ)) patch(id, () => ({ z: ++topZ, minimized: false }));
};
export const minimizeWindow = (id: string) => patch(id, () => ({ minimized: true }));
export const toggleMaximize = (id: string) => patch(id, (w) => ({ maximized: !w.maximized }));
export const setGeometry = (id: string, g: Partial<Pick<Win, 'x' | 'y' | 'w' | 'h'>>) =>
  patch(id, (w) => clampWindow({ ...w, ...g }, useWindows.getState().area));
export const setTitle = (id: string, title: string) => patch(id, () => ({ title }));
export const setPid = (id: string, pid: number | null) => patch(id, () => ({ pid }));
export const setParams = (id: string, params: Record<string, string>) => patch(id, () => ({ params }));
export const dropWindow = (id: string) =>
  useWindows.setState((s) => ({ windows: s.windows.filter((w) => w.id !== id) }));
export const setArea = (area: Area) =>
  useWindows.setState((s) => ({ area, windows: s.windows.map((w) => ({ ...w, ...clampWindow(w, area) })) }));
export const cycleFocus = () => {
  const open = [...useWindows.getState().windows].sort((a, b) => a.z - b.z);
  if (open.length > 1) focusWindow(open[0].id);
};
