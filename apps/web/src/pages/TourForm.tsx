import { useState } from 'react';
import type { Tour, TourStatus } from '../api';
import { ErrorNote, Field, STATUS_LABEL } from '../components/ui';
import { addDays, nights, today } from '../dates';

export type TourInput = {
  clientName: string;
  pax: number;
  startDate: string;
  endDate: string;
  status: TourStatus;
  contactPhone: string;
  contactEmail: string;
  notes: string;
};

export function tourToInput(t?: Tour): TourInput {
  const start = t?.startDate ?? addDays(today(), 30);
  return {
    clientName: t?.clientName ?? '',
    pax: t?.pax ?? 2,
    startDate: start,
    endDate: t?.endDate ?? addDays(start, 6),
    status: t?.status ?? 'draft',
    contactPhone: t?.contactPhone ?? '',
    contactEmail: t?.contactEmail ?? '',
    notes: t?.notes ?? '',
  };
}

/** Tour form. Only name, pax and dates are required; the rest can be added later. */
export function TourForm(props: {
  initial: TourInput;
  submitLabel: string;
  onSubmit: (v: TourInput) => Promise<void>;
  onCancel: () => void;
  compact?: boolean;
}) {
  const [v, setV] = useState(props.initial);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof TourInput>(k: K, value: TourInput[K]) => setV((p) => ({ ...p, [k]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await props.onSubmit(v);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const n = v.endDate >= v.startDate ? nights(v.startDate, v.endDate) : null;

  return (
    <form onSubmit={submit} className="form-grid">
      <Field label="Client / group name" full>
        <input required autoFocus value={v.clientName} onChange={(e) => set('clientName', e.target.value)} />
      </Field>
      <Field label="People">
        <input type="number" min={1} max={1000} required value={v.pax} onChange={(e) => set('pax', Number(e.target.value))} />
      </Field>
      <Field label="Status">
        <select value={v.status} onChange={(e) => set('status', e.target.value as TourStatus)}>
          {Object.entries(STATUS_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Start date">
        <input
          type="date"
          required
          value={v.startDate}
          onChange={(e) => {
            const start = e.target.value;
            // Keep the tour length when moving the start date.
            const len = n ?? 0;
            setV((p) => ({ ...p, startDate: start, endDate: start ? addDays(start, len) : p.endDate }));
          }}
        />
      </Field>
      <Field label="End date" hint={n !== null ? `${n + 1} days, ${n} nights` : 'End must be after start'}>
        <input type="date" required min={v.startDate} value={v.endDate} onChange={(e) => set('endDate', e.target.value)} />
      </Field>
      {!props.compact && (
        <>
          <Field label="Contact phone">
            <input type="tel" value={v.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} />
          </Field>
          <Field label="Contact email">
            <input type="email" value={v.contactEmail} onChange={(e) => set('contactEmail', e.target.value)} />
          </Field>
          <Field label="Notes" full>
            <textarea rows={3} value={v.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>
        </>
      )}
      <div className="field-full">
        <ErrorNote error={error} />
        <div className="actions">
          <button type="button" className="btn" onClick={props.onCancel}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : props.submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
