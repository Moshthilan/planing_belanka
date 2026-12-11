import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, type Conflict, type OverrideArg, type TourStatus } from '../api';

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    // showModal focuses the close button; move focus to the field marked autoFocus instead.
    ref.current?.querySelector<HTMLElement>('[data-autofocus], input:not([type=checkbox]), select, textarea')?.focus();
  }, []);
  return (
    <dialog ref={ref} className={`modal ${props.wide ? 'modal-wide' : ''}`} onClose={props.onClose} onCancel={props.onClose}>
      <header className="modal-head">
        <h2>{props.title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={props.onClose}>
          ×
        </button>
      </header>
      <div className="modal-body">{props.children}</div>
    </dialog>
  );
}

export function Field(props: { label: string; children: ReactNode; hint?: string; full?: boolean }) {
  return (
    <label className={`field ${props.full ? 'field-full' : ''}`}>
      <span className="field-label">{props.label}</span>
      {props.children}
      {props.hint && <span className="field-hint">{props.hint}</span>}
    </label>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <p className="error-note" role="alert">{msg}</p>;
}

export const STATUS_LABEL: Record<TourStatus, string> = {
  draft: 'Draft',
  planning: 'Planning',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export function StatusBadge({ status }: { status: TourStatus }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>;
}

export const CONFLICT_LABEL: Record<Conflict['code'], string> = {
  TOUR_OVERLAP: 'Tour overlap',
  STAY_OVERLAP: 'Two stays at once',
  ITEM_OVERLAP: 'Plan entries overlap',
  OUTSIDE_TOUR_DATES: 'Outside tour dates',
  RESOURCE_DOUBLE_BOOKED: 'Double booked',
};

export function ConflictList({ conflicts }: { conflicts: Conflict[] }) {
  return (
    <ul className="conflict-list">
      {conflicts.map((c, i) => (
        <li key={i}>
          <strong>{CONFLICT_LABEL[c.code]}</strong>
          <span>{c.message}</span>
        </li>
      ))}
    </ul>
  );
}

// ---- Schedule conflict prompt ----

type Prompt = { conflicts: Conflict[]; resolve: (reason: string | null) => void };
const ConflictContext = createContext<(conflicts: Conflict[]) => Promise<string | null>>(async () => null);

/** Shows the overlap warning and asks for an override reason. */
export function ConflictPromptProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [reason, setReason] = useState('');
  const ask = useCallback(
    (conflicts: Conflict[]) =>
      new Promise<string | null>((resolve) => {
        setReason('');
        setPrompt({ conflicts, resolve });
      }),
    [],
  );
  const close = (value: string | null) => {
    prompt?.resolve(value);
    setPrompt(null);
  };
  return (
    <ConflictContext.Provider value={ask}>
      {children}
      {prompt && (
        <Modal title="Schedule overlap" onClose={() => close(null)}>
          <p className="warn-lead">This change overlaps the existing schedule:</p>
          <ConflictList conflicts={prompt.conflicts} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              close(reason.trim());
            }}
          >
            <Field label="Reason for saving anyway" hint="Kept in the tour's history.">
              <input
                autoFocus
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Second guide arranged"
              />
            </Field>
            <div className="actions">
              <button type="button" className="btn" onClick={() => close(null)}>
                Go back and change it
              </button>
              <button type="submit" className="btn btn-warn">
                Save anyway
              </button>
            </div>
          </form>
        </Modal>
      )}
    </ConflictContext.Provider>
  );
}

/**
 * Wrap a save so that a 409 schedule conflict asks the user, then retries with the override.
 * Resolves to null if the user backs out.
 */
export function useSaveWithOverride() {
  const ask = useContext(ConflictContext);
  return useCallback(
    async <T,>(save: (override?: OverrideArg) => Promise<T>): Promise<T | null> => {
      try {
        return await save();
      } catch (err) {
        if (!(err instanceof ApiError) || !err.isConflict) throw err;
        const reason = await ask(err.conflicts);
        if (!reason) return null;
        return save({ reason });
      }
    },
    [ask],
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
