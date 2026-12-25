import { useState } from 'react';
import { version } from '../../../package.json';
import { appById, type AppProps } from '../../desktop/registry';
import { usePrefs } from '../../stores/prefs';
import { useWindows } from '../../stores/windows';
import { Button, Panel } from '../../ui/controls';
import { REPORT_FORM, describe, reportUrl } from './form';

export default function ReportApp({ params }: AppProps) {
  const theme = usePrefs((s) => s.theme);
  const windows = useWindows((s) => s.windows);
  const [copied, setCopied] = useState(false);
  const details = describe({
    version,
    browser: navigator.userAgent,
    view: `${innerWidth} × ${innerHeight}, pixel ratio ${devicePixelRatio}`,
    theme,
    // The names of the apps, not the window titles, which can contain names of files.
    openApps: [...new Set(windows.filter((w) => w.app !== 'report').map((w) => appById(w.app).title))],
    app: params.app,
    error: params.error,
  });
  return (
    <div className="page">
      <Panel title="Found a bug, or have an idea?">
        <p>
          Tell the maker of MOSAIC OS what you did, what you expected and what happened instead. The form
          opens in a new tab.
        </p>
        <div className="row">
          <a
            className="btn primary"
            style={{ textDecoration: 'none' }}
            href={reportUrl(REPORT_FORM, details)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open the report form
          </a>
        </div>
      </Panel>
      <Panel title="Technical details">
        <p className="muted">
          These lines help to find the cause and are added to the form. Google receives them when the form
          opens, and the maker when you send it. Your files are not included.
        </p>
        <pre className="mono" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {details}
        </pre>
        <div className="row">
          <Button
            small
            onClick={() =>
              void navigator.clipboard?.writeText(details).then(
                () => setCopied(true),
                () => undefined,
              )
            }
          >
            {copied ? 'Copied' : 'Copy the details'}
          </Button>
        </div>
      </Panel>
    </div>
  );
}
