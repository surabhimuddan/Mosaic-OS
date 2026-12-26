import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

// the file is gone after a new deploy, or the user is offline
export class LoadError extends Error {}

// React.lazy got stuck on "Loading" on slow machines: the kernel updates
// several times a second and React kept restarting the render. Plain state
// works.
export function deferred<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  waiting: ReactNode,
): ComponentType<P> {
  let loaded: ComponentType<P> | null = null;
  return function Deferred(props: P) {
    const [App, setApp] = useState(() => loaded);
    const [failure, setFailure] = useState<{ cause: unknown } | null>(null);
    useEffect(() => {
      if (App) return;
      let shown = true;
      load().then(
        (m) => {
          loaded = m.default;
          if (shown) setApp(() => m.default);
        },
        (cause: unknown) => shown && setFailure({ cause }),
      );
      return () => void (shown = false);
    }, [App]);
    // let the error boundary handle it
    if (failure) throw new LoadError('could not load the app', failure);
    return App ? <App {...props} /> : waiting;
  };
}
