/**
 * Where bug reports go: the pre-filled link of a Google Form, with the word DETAILS typed into the question
 * for technical details. While this is empty, nothing in the interface mentions reports.
 */
export const REPORT_FORM: string =
  'https://docs.google.com/forms/d/e/1FAIpQLSf1ZU6_vRUgqznuqIyU6XJq2ZAt4z_gDUbGwBYzlqC2KVc-Fg/viewform?usp=pp_url&entry.774101664=DETAILS';

const PLACEHOLDER = 'DETAILS';

/** The form with the technical details already filled in. A link without the placeholder is used as it is. */
export function reportUrl(form: string, details: string): string {
  const url = new URL(form);
  for (const [key, value] of url.searchParams)
    if (value.trim() === PLACEHOLDER) url.searchParams.set(key, details.slice(0, 1500));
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

/** Only facts about the program and the browser. Never the names or contents of the user's files. */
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
