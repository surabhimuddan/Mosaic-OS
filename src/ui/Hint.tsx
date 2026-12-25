import type { ReactNode } from 'react';
import { usePrefs } from '../stores/prefs';

/** Teaching text that can be turned off in Settings. */
export function Hint({ children }: { children: ReactNode }) {
  return usePrefs((p) => p.hints) ? <p className="note">{children}</p> : null;
}
