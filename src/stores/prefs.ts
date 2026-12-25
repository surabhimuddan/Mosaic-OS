import { create } from 'zustand';
import { DESKTOP_CONFIG, type SystemConfig } from '../kernel/core/SystemConfig';
import { savePrefs } from '../storage/db';
import { prefsSchema, type Prefs } from '../storage/schemas';

export const usePrefs = create<Prefs>(() => prefsSchema.parse({}));

export function setPrefs(patch: Partial<Prefs>): void {
  usePrefs.setState(patch);
  void savePrefs(prefsSchema.parse(usePrefs.getState()));
}

/** Boot configuration: the user's own, or the built-in desktop machine. */
export const bootConfig = (): SystemConfig => usePrefs.getState().config ?? DESKTOP_CONFIG;

export const prefersReducedMotion = (motion: Prefs['motion']): boolean =>
  motion === 'reduced' ||
  (motion === 'system' &&
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches);
