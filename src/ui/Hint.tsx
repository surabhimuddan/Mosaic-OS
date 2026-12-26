import type { ReactNode } from 'react';
import { usePrefs } from '../stores/prefs';

export function Hint({ children }: { children: ReactNode }) {
  return usePrefs((p) => p.hints) ? <p className="note">{children}</p> : null;
}
