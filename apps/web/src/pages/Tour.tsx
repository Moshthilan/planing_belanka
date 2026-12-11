import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Api, type Assignment, type Conflict, type ItemKind, type PlanItem, type Tour, type TourStatus } from '../api';
import { ConflictList, Empty, ErrorNote, Field, Modal, STATUS_LABEL, useSaveWithOverride } from '../components/ui';
import { addDays, dateOf, eachDay, formatDate, formatDay, nights, timeOf } from '../dates';
import { TourForm, tourToInput } from './TourForm';

const KIND_LABEL: Record<ItemKind, string> = {
  stay: 'Stay',
  activity: 'Activity',
  transfer: 'Transfer',
  meal: 'Meal',
  other: 'Other',
};
const KIND_ICON: Record<ItemKind, string> = { stay: '🏨', activity: '🎯', transfer: '🚐', meal: '🍽', other: '📌' };

export function TourPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const save = useSaveWithOverride();
  const detail = useQuery({ queryKey: ['tour', id], queryFn: () => Api.tour(id!) });
  const [editing, setEditing] = useState(false);
  const [itemModal, setItemModal] = useState<{ item?: PlanItem; day?: string; kind?: ItemKind } | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (detail.isPending) return <div className="page muted">Loading…</div>;
  if (detail.isError) return <div className="page"><ErrorNote error={detail.error} /></div>;
  const { tour, items, assignments, conflicts, overrides } = detail.data;

  const refresh = () => qc.invalidateQueries();
  const itemConflicts = (itemId: string) => conflicts.filter((c) => c.itemId === itemId);

  const changeStatus = async (status: TourStatus) => {
    setError(null);
    try {
      if (await save((o) => Api.updateTour(tour.id, { status }, o))) await refresh();
    } catch (e) {
      setError(e);
    }
  };

  const remove = async () => {
    if (!confirm(`Delete ${tour.reference} (${tour.clientName}) and its whole plan? This cannot be undone.`)) return;
    await Api.deleteTour(tour.id);
    await qc.invalidateQueries();
    navigate('/tours');
  };

  const days = eachDay(tour.startDate, tour.endDate);
  const outside = items.filter((i) => i.endsAt <= `${tour.startDate}T00:00` || i.startsAt >= `${addDays(tour.endDate, 1)}T00:00`);

  return (
    <div className="page">
      <Link to="/tours" className="back">
        ← Tours
      </Link>
      <header className="page-head">
        <div>
          <p className="mono muted">{tour.reference}</p>
          <h1>{tour.clientName}</h1>
          <p className="muted">
            {tour.pax} {tour.pax === 1 ? 'person' : 'people'} · {formatDate(tour.startDate)} → {formatDate(tour.endDate)} ·{' '}
            {days.length} days, {nights(tour.startDate, tour.endDate)} nights
          </p>
        </div>
        <div className="toolbar">
          <select
            className={`status-select badge-${tour.status}`}
            value={tour.status}
            onChange={(e) => changeStatus(e.target.value as TourStatus)}
            aria-label="Status"
          >
            {Object.entries(STATUS_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <button className="btn" onClick={() => setEditing(true)}>
            Edit details
          </button>
          <button className="btn btn-danger-ghost" onClick={remove}>
            Delete
          </button>
        </div>
      </header>
      <ErrorNote error={error} />

      {conflicts.length > 0 && (
        <div className="panel panel-warn">
          <strong>
            ⚠ {conflicts.length} schedule {conflicts.length === 1 ? 'conflict' : 'conflicts'}
          </strong>
          <ConflictList conflicts={conflicts} />
          <RelatedTourLinks conflicts={conflicts} />
        </div>
      )}

      <div className="tour-layout">
        <section className="plan">
          <div className="section-head">
            <h2>Day-by-day plan</h2>
            <div className="toolbar">
              <button className="btn btn-small" onClick={() => setItemModal({ day: tour.startDate, kind: 'stay' })}>
                + Stay
              </button>
              <button className="btn btn-small btn-primary" onClick={() => setItemModal({ day: tour.startDate })}>
                + Plan entry
              </button>
            </div>
          </div>
          {items.length === 0 && (
            <Empty>
              No plan yet. Start with where the group stays (<strong>+ Stay</strong>), then add activities, transfers and meals day by day.
            </Empty>
          )}
          {days.map((d, idx) => (
            <DayCard
              key={d}
              day={d}
              index={idx + 1}
              items={items}
              conflictsFor={itemConflicts}
              onAdd={(kind) => setItemModal({ day: d, kind })}
              onEdit={(item) => setItemModal({ item })}
            />
          ))}
          {outside.length > 0 && (
            <div className="day day-outside">
              <div className="day-head">
                <strong>Outside the tour dates</strong>
              </div>
              {outside.map((i) => (
                <ItemRow key={i.id} item={i} conflicts={itemConflicts(i.id)} onEdit={() => setItemModal({ item: i })} showDate />
              ))}
            </div>
          )}
        </section>

        <aside className="tour-side">
          <div className="panel">
            <h3>Details</h3>
            <dl className="dl">
              <dt>Phone</dt>
              <dd>{tour.contactPhone ? <a href={`tel:${tour.contactPhone}`}>{tour.contactPhone}</a> : '—'}</dd>
              <dt>Email</dt>
              <dd>{tour.contactEmail ? <a href={`mailto:${tour.contactEmail}`}>{tour.contactEmail}</a> : '—'}</dd>
              <dt>Notes</dt>
              <dd className="pre">{tour.notes || '—'}</dd>
            </dl>
          </div>

          <div className="panel">
            <div className="section-head">
              <h3>Guides &amp; vehicles</h3>
              <button className="btn btn-small" onClick={() => setAssigning(true)}>
                + Book
              </button>
            </div>
            {assignments.length === 0 ? (
              <p className="muted small">Nobody booked yet.</p>
            ) : (
              <ul className="assign-list">
                {assignments.map((a) => (
                  <AssignmentRow
                    key={a.id}
                    a={a}
                    tour={tour}
                    conflicted={conflicts.some((c) => c.assignmentId === a.id)}
                    onRemove={async () => {
                      await Api.deleteAssignment(tour.id, a.id);
                      await refresh();
                    }}
                  />
                ))}
              </ul>
            )}
          </div>

          {overrides.length > 0 && (
            <div className="panel">
              <h3>Override history</h3>
              <ul className="history">
                {overrides.map((o) => (
                  <li key={o.id}>
                    <span className="muted small">
                      {new Date(o.createdAt).toLocaleString('en-GB')} · {o.userName ?? 'API'}
                    </span>
                    <span>“{o.reason}”</span>
                    <span className="muted small">{o.conflicts.map((c) => c.message).join('; ')}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      {editing && (
        <Modal title={`Edit ${tour.reference}`} onClose={() => setEditing(false)}>
          <TourForm
            initial={tourToInput(tour)}
            submitLabel="Save"
            onCancel={() => setEditing(false)}
            onSubmit={async (v) => {
              const ok = await save((o) => Api.updateTour(tour.id, v, o));
              if (!ok) return;
              await refresh();
              setEditing(false);
            }}
          />
        </Modal>
      )}
      {itemModal && <ItemModal tour={tour} {...itemModal} onClose={() => setItemModal(null)} onSaved={refresh} />}
      {assigning && <AssignModal tour={tour} onClose={() => setAssigning(false)} onSaved={refresh} />}
    </div>
  );
}

function RelatedTourLinks({ conflicts }: { conflicts: Conflict[] }) {
  const ids = [...new Set(conflicts.map((c) => c.relatedTourId).filter(Boolean))] as string[];
  if (!ids.length) return null;
  return (
    <p className="small">
      Open the other {ids.length === 1 ? 'tour' : 'tours'}:{' '}
      {ids.map((id, i) => (
        <span key={id}>
          {i > 0 && ', '}
          <Link to={`/tours/${id}`}>#{i + 1}</Link>
        </span>
      ))}
    </p>
  );
}

function DayCard(props: {
  day: string;
  index: number;
  items: PlanItem[];
  conflictsFor: (id: string) => Conflict[];
  onAdd: (kind?: ItemKind) => void;
  onEdit: (item: PlanItem) => void;
}) {
  const { day, items } = props;
  const dayStart = `${day}T00:00`;
  const dayEnd = `${addDays(day, 1)}T00:00`;
  // The hotel for tonight: a stay that covers the evening of this day.
  const tonight = items.find((i) => i.kind === 'stay' && i.startsAt < `${day}T23:59` && i.endsAt > `${day}T23:59`);
  const checkouts = items.filter((i) => i.kind === 'stay' && dateOf(i.endsAt) === day && i.startsAt < dayStart);
  const entries = items
    .filter((i) => i.startsAt >= dayStart && i.startsAt < dayEnd)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  return (
    <div className="day">
      <div className="day-head">
        <div>
          <span className="day-num">Day {props.index}</span> <strong>{formatDay(day)}</strong>
        </div>
        <div className="day-stay">
          {tonight ? (
            <span title={tonight.location ?? ''}>🌙 {tonight.title}</span>
          ) : (
            <button className="link warn-link" onClick={() => props.onAdd('stay')}>
              No stay tonight · add
            </button>
          )}
        </div>
      </div>
      {checkouts.map((s) => (
        <div key={`out-${s.id}`} className="item item-checkout" onClick={() => props.onEdit(s)}>
          <span className="time">{timeOf(s.endsAt)}</span>
          <span className="muted">Check-out · {s.title}</span>
        </div>
      ))}
      {entries.map((i) => (
        <ItemRow key={i.id} item={i} conflicts={props.conflictsFor(i.id)} onEdit={() => props.onEdit(i)} />
      ))}
      <button className="add-row" onClick={() => props.onAdd()}>
        + Add to {formatDay(day)}
      </button>
    </div>
  );
}

function ItemRow({ item, conflicts, onEdit, showDate }: { item: PlanItem; conflicts: Conflict[]; onEdit: () => void; showDate?: boolean }) {
  const multiDay = dateOf(item.startsAt) !== dateOf(item.endsAt);
  return (
    <div className={`item item-${item.kind} ${conflicts.length ? 'item-conflict' : ''}`} onClick={onEdit} role="button" tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onEdit()}>
      <span className="time">
        {showDate && `${dateOf(item.startsAt)} `}
        {timeOf(item.startsAt)}
        <small>
          {' '}
          – {multiDay ? `${formatDay(dateOf(item.endsAt))} ` : ''}
          {timeOf(item.endsAt)}
        </small>
      </span>
      <span className="item-main">
        <span className="kind">{KIND_ICON[item.kind]}</span>
        <span>
          <strong>{item.kind === 'stay' ? `Check-in · ${item.title}` : item.title}</strong>
          {item.location && <span className="muted"> · {item.location}</span>}
          {item.kind === 'stay' && <span className="muted"> · {nights(dateOf(item.startsAt), dateOf(item.endsAt))} night(s)</span>}
          {item.confirmationRef && <span className="ref">#{item.confirmationRef}</span>}
          {item.notes && <span className="item-notes">{item.notes}</span>}
          {conflicts.map((c, k) => (
            <span key={k} className="item-warn">
              ⚠ {c.message}
            </span>
          ))}
        </span>
      </span>
    </div>
  );
}

function ItemModal(props: { tour: Tour; item?: PlanItem; day?: string; kind?: ItemKind; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const save = useSaveWithOverride();
  const day = props.day ?? props.tour.startDate;
  const initialKind = props.item?.kind ?? props.kind ?? 'activity';
  const [v, setV] = useState({
    kind: initialKind,
    title: props.item?.title ?? '',
    location: props.item?.location ?? '',
    startsAt: props.item?.startsAt ?? (initialKind === 'stay' ? `${day}T14:00` : `${day}T09:00`),
    endsAt: props.item?.endsAt ?? (initialKind === 'stay' ? `${addDays(day, 1)}T11:00` : `${day}T10:00`),
    confirmationRef: props.item?.confirmationRef ?? '',
    notes: props.item?.notes ?? '',
  });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const isStay = v.kind === 'stay';
  const set = (k: keyof typeof v, value: string) => setV((p) => ({ ...p, [k]: value }));

  const setKind = (kind: ItemKind) => {
    // Sensible default times when switching between a stay and a timed entry on a new entry.
    if (!props.item) {
      const d = dateOf(v.startsAt);
      if (kind === 'stay') setV((p) => ({ ...p, kind, startsAt: `${d}T14:00`, endsAt: `${addDays(d, 1)}T11:00` }));
      else if (v.kind === 'stay') setV((p) => ({ ...p, kind, startsAt: `${d}T09:00`, endsAt: `${d}T10:00` }));
      else setV((p) => ({ ...p, kind }));
    } else setV((p) => ({ ...p, kind }));
  };

  const setStart = (startsAt: string) => {
    // Keep the duration when the start moves.
    const dur = Date.parse(v.endsAt) - Date.parse(v.startsAt);
    const end = new Date(Date.parse(`${startsAt}:00Z`) + (Number.isFinite(dur) && dur > 0 ? dur : 3600000));
    setV((p) => ({ ...p, startsAt, endsAt: end.toISOString().slice(0, 16) }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...v, location: v.location || null, confirmationRef: v.confirmationRef || null, notes: v.notes || null };
      const res = await save((o) =>
        props.item ? Api.updateItem(props.tour.id, props.item.id, body, o) : Api.addItem(props.tour.id, body, o),
      );
      if (res) {
        await props.onSaved();
        props.onClose();
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!props.item || !confirm(`Delete "${props.item.title}"?`)) return;
    await Api.deleteItem(props.tour.id, props.item.id);
    await props.onSaved();
    props.onClose();
  };

  return (
    <Modal title={props.item ? 'Edit plan entry' : isStay ? 'Add a stay' : 'Add a plan entry'} onClose={props.onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Type" full>
          <div className="segmented">
            {(Object.keys(KIND_LABEL) as ItemKind[]).map((k) => (
              <button type="button" key={k} className={v.kind === k ? 'on' : ''} onClick={() => setKind(k)}>
                {KIND_ICON[k]} {KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </Field>
        <Field label={isStay ? 'Hotel / accommodation' : 'What'} full>
          <input required autoFocus value={v.title} onChange={(e) => set('title', e.target.value)}
            placeholder={isStay ? 'e.g. Jetwing Lighthouse' : 'e.g. Sigiriya rock climb'} />
        </Field>
        <Field label={isStay ? 'Town' : 'Where'} full>
          <input value={v.location} onChange={(e) => set('location', e.target.value)} placeholder="e.g. Galle" />
        </Field>
        <Field label={isStay ? 'Check-in' : 'Starts'}>
          <input type="datetime-local" required value={v.startsAt} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label={isStay ? 'Check-out' : 'Ends'}
          hint={isStay && v.endsAt > v.startsAt ? `${nights(dateOf(v.startsAt), dateOf(v.endsAt))} night(s)` : undefined}>
          <input type="datetime-local" required min={v.startsAt} value={v.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
        </Field>
        <Field label="Confirmation / booking ref" full>
          <input value={v.confirmationRef} onChange={(e) => set('confirmationRef', e.target.value)} />
        </Field>
        <Field label="Notes" full>
          <textarea rows={2} value={v.notes} onChange={(e) => set('notes', e.target.value)} />
        </Field>
        <div className="field-full">
          <ErrorNote error={error} />
          <div className="actions">
            {props.item && (
              <button type="button" className="btn btn-danger-ghost push-left" onClick={remove}>
                Delete
              </button>
            )}
            <button type="button" className="btn" onClick={props.onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function AssignmentRow({ a, tour, conflicted, onRemove }: { a: Assignment; tour: Tour; conflicted: boolean; onRemove: () => void }) {
  const whole = !a.startDate && !a.endDate;
  return (
    <li className={conflicted ? 'item-conflict' : ''}>
      <div>
        <strong>{a.resourceName}</strong> <span className="muted small">{a.resourceType}</span>
        <div className="muted small">
          {whole ? 'Whole tour' : `${formatDate(a.startDate ?? tour.startDate)} → ${formatDate(a.endDate ?? tour.endDate)}`}
          {conflicted && ' · ⚠ double booked'}
        </div>
      </div>
      <button className="icon-btn" aria-label={`Remove ${a.resourceName}`} onClick={() => confirm(`Remove ${a.resourceName} from this tour?`) && onRemove()}>
        ×
      </button>
    </li>
  );
}

function AssignModal({ tour, onClose, onSaved }: { tour: Tour; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const save = useSaveWithOverride();
  const resources = useQuery({ queryKey: ['resources'], queryFn: () => Api.resources() });
  const [resourceId, setResourceId] = useState('');
  const [whole, setWhole] = useState(true);
  const [startDate, setStartDate] = useState(tour.startDate);
  const [endDate, setEndDate] = useState(tour.endDate);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const body = { resourceId, startDate: whole ? null : startDate, endDate: whole ? null : endDate };
      if (await save((o) => Api.addAssignment(tour.id, body, o))) {
        await onSaved();
        onClose();
      }
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal title="Book a guide, driver or vehicle" onClose={onClose}>
      {resources.data?.length === 0 ? (
        <p>
          No guides, drivers or vehicles yet. <Link to="/resources">Add them first</Link>.
        </p>
      ) : (
        <form className="form-grid" onSubmit={submit}>
          <Field label="Who / what" full>
            <select required value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
              <option value="">Choose…</option>
              {resources.data?.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.type})
                </option>
              ))}
            </select>
          </Field>
          <label className="check field-full">
            <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} /> For the whole tour (follows the tour if its
            dates change)
          </label>
          {!whole && (
            <>
              <Field label="From">
                <input type="date" required min={tour.startDate} max={tour.endDate} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </Field>
              <Field label="To">
                <input type="date" required min={startDate} max={tour.endDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </Field>
            </>
          )}
          <div className="field-full">
            <ErrorNote error={error} />
            <div className="actions">
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button className="btn btn-primary">Book</button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
