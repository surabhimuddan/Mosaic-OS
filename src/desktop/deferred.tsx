import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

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
    // let the error boundary handle it
    if (failure) throw failure.reason;
    return App ? <App {...props} /> : waiting;
  };
}
