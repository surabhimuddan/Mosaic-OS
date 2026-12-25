import { create } from 'zustand';

export interface Notice {
  id: number;
  title: string;
  body?: string;
  tone: 'info' | 'good' | 'warn' | 'bad';
  at: number;
}

interface UiStore {
  xray: boolean;
  launcher: boolean;
  notices: boolean;
  /** Kept for the notification centre; the newest few also appear briefly on screen. */
  history: Notice[];
  toasts: Notice[];
  dialog: { title: string; body: string; confirm: string; danger?: boolean; onConfirm: () => void } | null;
}

export const useUi = create<UiStore>(() => ({
  xray: false,
  launcher: false,
  notices: false,
  history: [],
  toasts: [],
  dialog: null,
}));

let nextId = 1;
export function notify(title: string, body?: string, tone: Notice['tone'] = 'info'): void {
  const n: Notice = { id: nextId++, title, body, tone, at: Date.now() };
  useUi.setState((s) => ({ history: [n, ...s.history].slice(0, 40), toasts: [...s.toasts, n].slice(-3) }));
  setTimeout(() => dismissToast(n.id), 5200);
}
export const dismissToast = (id: number) =>
  useUi.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));

/** Ask before anything that cannot be undone. */
export const confirm = (dialog: NonNullable<UiStore['dialog']>) => useUi.setState({ dialog });
