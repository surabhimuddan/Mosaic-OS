import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

/**
 * Load a component's code when it is first shown.
 *
 * Not `React.lazy`: React fills in what a Suspense boundary was waiting for at a low priority, and starts
 * over whenever something more urgent changes. The running machine changes the screen several times a
 * second, so on a slow computer a demanding app never got past "Loading". An ordinary state update is
 * rendered in one go.
 */
export function deferred<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  waiting: ReactNode,
): ComponentType<P> {
  let loaded: ComponentType<P> | null = null;
  return function Deferred(props: P) {
    const [App, setApp] = useState(() => loaded);
    const [failure, setFailure] = useState<{ reason: unknown } | null>(null);
    useEffect(() => {
      if (App) return;
      let shown = true;
      load().then(
        (m) => {
          loaded = m.default;
          if (shown) setApp(() => m.default);
        },
        (reason: unknown) => shown && setFailure({ reason }),
      );
      return () => void (shown = false);
    }, [App]);
    // For the error boundary around the app, which offers to try again.
    if (failure) throw failure.reason;
    return App ? <App {...props} /> : waiting;
  };
}
