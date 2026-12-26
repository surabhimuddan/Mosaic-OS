// Pre-filled Google Form link. DETAILS gets replaced below, an empty string
// hides the app.
export const REPORT_FORM: string =
  'https://docs.google.com/forms/d/e/1FAIpQLSf1ZU6_vRUgqznuqIyU6XJq2ZAt4z_gDUbGwBYzlqC2KVc-Fg/viewform?usp=pp_url&entry.774101664=DETAILS';

const PLACEHOLDER = 'DETAILS';

export function reportUrl(form: string, details: string): string {
  const url = new URL(form);
  for (const [key, value] of url.searchParams)
    if (value.trim() === PLACEHOLDER)
      url.searchParams.set(key, details.slice(0, 1500));
  return url.href;
}

export interface ReportFacts {
  version: string;
  browser: string;
  view: string;
  theme: string;
  openApps: string[];
  app?: string;
  error?: string;
}

// never include file names or contents here
export const describe = (f: ReportFacts): string =>
  [
    `MOSAIC OS ${f.version}`,
    f.app && `App: ${f.app}`,
    f.error && `Error: ${f.error}`,
    `Browser: ${f.browser}`,
    `Window: ${f.view}`,
    `Theme: ${f.theme}`,
    `Open apps: ${f.openApps.join(', ') || 'none'}`,
  ]
    .filter(Boolean)
    .join('\n');
