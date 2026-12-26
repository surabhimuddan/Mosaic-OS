import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { dismissToast, useUi } from '../stores/ui';
import { Button } from '../ui/controls';

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          <div className="grow">
            <strong>{t.title}</strong>
            {t.body && <p>{t.body}</p>}
          </div>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => dismissToast(t.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function NoticeCentre() {
  const { notices, history } = useUi();
  if (!notices) return null;
  return (
    <aside
      className="notice-centre"
      aria-label="Notifications"
      onKeyDown={(e) =>
        e.key === 'Escape' && useUi.setState({ notices: false })
      }
    >
      <div className="row spread">
        <h2>Notifications</h2>
        <Button
          small
          kind="quiet"
          disabled={!history.length}
          onClick={() => useUi.setState({ history: [] })}
        >
          Clear
        </Button>
      </div>
      {history.map((n) => (
        <div key={n.id} className={`toast ${n.tone}`}>
          <div className="grow">
            <strong>{n.title}</strong>
            {n.body && <p>{n.body}</p>}
            <small className="muted">
              {new Date(n.at).toLocaleTimeString()}
            </small>
          </div>
        </div>
      ))}
      {!history.length && <p className="empty">Nothing has happened yet.</p>}
    </aside>
  );
}

export function Dialog() {
  const dialog = useUi((s) => s.dialog);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // showModal throws if it's already open
    if (dialog && !ref.current?.open) ref.current?.showModal?.();
  }, [dialog]);
  if (!dialog) return null;
  const close = () => useUi.setState({ dialog: null });
  return (
    <dialog
      ref={ref}
      className="modal"
      onClose={close}
      aria-labelledby="dialog-title"
    >
      <h2 id="dialog-title">{dialog.title}</h2>
      <p>{dialog.body}</p>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <Button onClick={close}>Cancel</Button>
        <Button
          kind={dialog.danger ? 'danger' : 'primary'}
          onClick={() => {
            close();
            dialog.onConfirm();
          }}
        >
          {dialog.confirm}
        </Button>
      </div>
    </dialog>
  );
}
