// DOM matchers and shims are only needed by the jsdom suites.
if (typeof window !== 'undefined') {
  await import('@testing-library/jest-dom/vitest');
  // @ts-expect-error the package ships types that its exports map does not expose
  await import('fake-indexeddb/auto');
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
}
export {};
