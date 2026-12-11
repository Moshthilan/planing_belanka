import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Api, type Conflict, type Tour } from '../api';
import { ConflictList, Empty } from '../components/ui';
import {
  addMonths,
  daysBetween,
  eachDay,
  endOfMonth,
  formatMonth,
  startOfMonth,
  today,
  weekday,
} from '../dates';
import { NewTourModal } from './NewTour';

const DAY_W = 34;

/** Pack tours into lanes so overlapping tours sit on separate rows. */
function lanes<T extends Tour>(tours: T[]): T[][] {
  const rows: T[][] = [];
  for (const t of [...tours].sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    const row = rows.find((r) => r[r.length - 1]!.endDate < t.startDate);
    if (row) row.push(t);
    else rows.push([t]);
  }
  return rows;
}

export function TimelinePage() {
  const [anchor, setAnchor] = useState(startOfMonth(today()));
  const [months, setMonths] = useState(2);
  const [newOn, setNewOn] = useState<string | null>(null);
  const navigate = useNavigate();

  const from = anchor;
  const to = endOfMonth(addMonths(anchor, months - 1));
  const days = useMemo(() => eachDay(from, to), [from, to]);

  const tours = useQuery({ queryKey: ['tours', { from, to }], queryFn: () => Api.tours({ from, to }) });
  const conflicts = useQuery({ queryKey: ['conflicts', { from, to }], queryFn: () => Api.conflicts(from, to) });

  const visible = (tours.data?.data ?? []).filter((t) => t.status !== 'cancelled');
  const rows = lanes(visible);
  const byTour = new Map<string, Conflict[]>();
  for (const c of conflicts.data?.conflicts ?? []) byTour.set(c.tourId, [...(byTour.get(c.tourId) ?? []), c]);
  const todayStr = today();

  // Busy count per day, so heavy days stand out.
  const load = days.map((d) => visible.filter((t) => t.startDate <= d && d <= t.endDate).length);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Timeline</h1>
          <p className="muted">
            {formatMonth(from)}
            {months > 1 && ` – ${formatMonth(to)}`} · {visible.length} tours
          </p>
        </div>
        <div className="toolbar">
          <button className="btn" onClick={() => setAnchor(addMonths(anchor, -1))} aria-label="Previous month">
            ←
          </button>
          <button className="btn" onClick={() => setAnchor(startOfMonth(today()))}>
            Today
          </button>
          <button className="btn" onClick={() => setAnchor(addMonths(anchor, 1))} aria-label="Next month">
            →
          </button>
          <select value={months} onChange={(e) => setMonths(Number(e.target.value))} aria-label="Range">
            <option value={1}>1 month</option>
            <option value={2}>2 months</option>
            <option value={3}>3 months</option>
            <option value={6}>6 months</option>
          </select>
          <button className="btn btn-primary" onClick={() => setNewOn(todayStr > from ? todayStr : from)}>
            + New tour
          </button>
        </div>
      </header>

      {(conflicts.data?.conflicts.length ?? 0) > 0 && (
        <details className="panel panel-warn">
          <summary>
            ⚠ {conflicts.data!.conflicts.length} schedule {conflicts.data!.conflicts.length === 1 ? 'conflict' : 'conflicts'} in this
            period
          </summary>
          <ConflictList conflicts={conflicts.data!.conflicts} />
        </details>
      )}

      <div className="timeline-wrap">
        <div className="timeline" style={{ width: days.length * DAY_W, ['--day-w' as string]: `${DAY_W}px` }}>
          <div className="tl-months">
            {days.map((d, i) =>
              d.endsWith('-01') || i === 0 ? (
                <div key={d} className="tl-month" style={{ left: i * DAY_W }}>
                  {formatMonth(d)}
                </div>
              ) : null,
            )}
          </div>
          <div className="tl-days">
            {days.map((d, i) => (
              <button
                key={d}
                className={`tl-day ${weekday(d) === 0 || weekday(d) === 6 ? 'weekend' : ''} ${d === todayStr ? 'today' : ''}`}
                title={`${d}: ${load[i]} tour(s). Click to add a tour starting this day.`}
                onClick={() => setNewOn(d)}
              >
                <span>{Number(d.slice(8))}</span>
                <i className={`load load-${Math.min(load[i]!, 3)}`} />
              </button>
            ))}
          </div>
          <div className="tl-body" style={{ minHeight: Math.max(rows.length, 3) * 44 + 12 }}>
            {days.map((d, i) => (
              <div
                key={d}
                className={`tl-col ${weekday(d) === 0 || weekday(d) === 6 ? 'weekend' : ''} ${d === todayStr ? 'today' : ''}`}
                style={{ left: i * DAY_W }}
              />
            ))}
            {rows.map((row, r) =>
              row.map((t) => {
                const s = t.startDate < from ? from : t.startDate;
                const e = t.endDate > to ? to : t.endDate;
                const left = daysBetween(from, s) * DAY_W;
                const width = (daysBetween(s, e) + 1) * DAY_W - 4;
                const c = byTour.get(t.id);
                return (
                  <button
                    key={t.id}
                    className={`tl-bar status-${t.status} ${c ? 'has-conflict' : ''}`}
                    style={{ left: left + 2, width, top: r * 44 + 8 }}
                    onClick={() => navigate(`/tours/${t.id}`)}
                    title={`${t.reference} · ${t.clientName} · ${t.pax} pax\n${t.startDate} → ${t.endDate}${
                      c ? `\n⚠ ${c.map((x) => x.message).join('\n⚠ ')}` : ''
                    }`}
                  >
                    {c && <span className="bar-warn">⚠</span>}
                    <strong>{t.clientName}</strong>
                    <span>
                      {t.pax} pax · {t.itemCount ? `${t.itemCount} entries` : 'no plan yet'}
                    </span>
                  </button>
                );
              }),
            )}
          </div>
        </div>
      </div>
      {tours.isSuccess && visible.length === 0 && (
        <Empty>
          No tours in this period. <button className="link" onClick={() => setNewOn(from)}>Add one</button> or{' '}
          <Link to="/tours">see all tours</Link>.
        </Empty>
      )}

      <div className="legend">
        <span className="dot status-draft" /> Draft <span className="dot status-planning" /> Planning
        <span className="dot status-confirmed" /> Confirmed <span className="dot status-completed" /> Completed
        <span className="dot conflict" /> Has a conflict
      </div>

      {newOn && <NewTourModal startDate={newOn} onClose={() => setNewOn(null)} />}
    </div>
  );
}
