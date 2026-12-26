import { Button } from '../ui/controls';
import { Logo } from './PixelIcon';

export interface BootStep {
  label: string;
  detail?: string;
  ms: number;
  /** Until the line appears, in ms. */
  delay: number;
}

export function BootScreen({ steps, onSkip }: { steps: BootStep[]; onSkip: () => void }) {
  return (
    <main className="boot" aria-label="Starting MOSAIC OS">
      <div className="boot-inner">
        <div className="boot-logo">
          <Logo size={96} />
        </div>
        <h1 className="brand">MOSAIC OS</h1>
        <p className="muted">See what happens beneath the desktop.</p>
        <ol className="boot-log mono" aria-live="polite">
          {steps.map((s) => (
            <li key={s.label} style={{ animationDelay: `${s.delay}ms` }}>
              <span className="ok">ok</span> {s.label}
              {s.detail && <span className="muted">: {s.detail}</span>}
              <span className="muted"> ({s.ms.toFixed(0)} ms)</span>
            </li>
          ))}
        </ol>
        <Button kind="quiet" onClick={onSkip}>
          Skip
        </Button>
      </div>
    </main>
  );
}
