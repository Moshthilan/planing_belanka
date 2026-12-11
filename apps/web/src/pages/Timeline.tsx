import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Api, type Conflict, type Tour } from '../api';
import { ConflictList, Empty } from '../components/ui';
import {
  addDays,
  addMonths,
  daysBetween,
  eachDay,
  endOfMonth,
  formatMonth,
  startOfMonth,
  today,
  weekday,
} from '../dates';
import { useIsNarrow } from '../hooks';
import { NewTourModal } from './NewTour';

/** Width of one day column: narrower on phones so more of the month fits on screen. */
const DAY_W = 34;
const DAY_W_NARROW = 28;

/** Horizontal: tours as bars across the days. Monthly: a calendar grid, one row per week. */
type View = 'chart' | 'month';
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Days since the Monday that starts the date's week. */
const sinceMonday = (d: string) => (weekday(d) + 6) % 7;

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
  const narrow = useIsNarrow();
  const [anchor, setAnchor] = useState(startOfMonth(today()));
  const [months, setMonths] = useState(() => (window.matchMedia('(max-width: 760px)').matches ? 1 : 2));
  const [view, setViewState] = useState<View>(() => (localStorage.getItem('timeline-view') === 'month' ? 'month' : 'chart'));
  const setView = (v: View) => {
    localStorage.setItem('timeline-view', v);
    setViewState(v);
  };
  const [newOn, setNewOn] = useState<string | null>(null);
  const navigate = useNavigate();
  const dayW = narrow ? DAY_W_NARROW : DAY_W;
  const scroller = useRef<HTMLDivElement>(null);

  // The monthly grid runs from the Monday before the 1st to the Sunday after the month's last day.
  const monthEnd = endOfMonth(anchor);
  const rangeEnd = view === 'month' ? monthEnd : endOfMonth(addMonths(anchor, months - 1));
  const from = view === 'month' ? addDays(anchor, -sinceMonday(anchor)) : anchor;
  const to = view === 'month' ? addDays(monthEnd, 6 - sinceMonday(monthEnd)) : rangeEnd;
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

  // Bring today into view (a little in from the left) when the chart opens or moves to the current month.
  const todayIndex = days.indexOf(todayStr);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = todayIndex > 0 ? Math.max(0, (todayIndex - 2) * dayW) : 0;
  }, [from, todayIndex, dayW, view]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Timeline</h1>
          <p className="muted">
            {formatMonth(anchor)}
            {rangeEnd > monthEnd && ` – ${formatMonth(rangeEnd)}`} · {visible.length} tours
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
          <div className="segmented" role="group" aria-label="View">
            <button className={view === 'chart' ? 'on' : ''} onClick={() => setView('chart')}>
              Horizontal
            </button>
            <button className={view === 'month' ? 'on' : ''} onClick={() => setView('month')}>
              Monthly
            </button>
          </div>
          {view === 'chart' && (
            <select value={months} onChange={(e) => setMonths(Number(e.target.value))} aria-label="Range">
              <option value={1}>1 month</option>
              <option value={2}>2 months</option>
              <option value={3}>3 months</option>
              <option value={6}>6 months</option>
            </select>
          )}
          <button className="btn btn-primary" onClick={() => setNewOn(todayStr > anchor ? todayStr : anchor)}>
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

      {view === 'month' ? (
        <MonthGrid
          days={days}
          month={anchor.slice(0, 7)}
          tours={visible}
          byTour={byTour}
          onOpen={(id) => navigate(`/tours/${id}`)}
          onAdd={setNewOn}
        />
      ) : (
      <div className="timeline-wrap" ref={scroller}>
        <div className="timeline" style={{ width: days.length * dayW, ['--day-w' as string]: `${dayW}px` }}>
          <div className="tl-months">
            {/* One block per month; the label inside sticks to the left edge while the chart scrolls. */}
            {days.map((d, i) => {
              if (!(d.endsWith('-01') || i === 0)) return null;
              const last = endOfMonth(d) < to ? endOfMonth(d) : to;
              return (
                <div key={d} className="tl-month" style={{ left: i * dayW, width: (daysBetween(d, last) + 1) * dayW }}>
                  <span>{formatMonth(d)}</span>
                </div>
              );
            })}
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
                style={{ left: i * dayW }}
              />
            ))}
            {rows.map((row, r) =>
              row.map((t) => {
                const s = t.startDate < from ? from : t.startDate;
                const e = t.endDate > to ? to : t.endDate;
                const left = daysBetween(from, s) * dayW;
                const width = (daysBetween(s, e) + 1) * dayW - 4;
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
                    <span className="tl-label">
                      <strong>{t.clientName}</strong>
                      <span>
                        {t.pax} pax · {t.itemCount ? `${t.itemCount} entries` : 'no plan yet'}
                      </span>
                    </span>
                  </button>
                );
              }),
            )}
          </div>
        </div>
      </div>
      )}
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

/**
 * Calendar month: one row per week (Monday first). Each tour is a bar across the days it covers in that week;
 * overlapping tours stack in lanes. Tap a day to add a tour starting then, tap a bar to open the tour.
 */
function MonthGrid(props: {
  days: string[];
  month: string;
  tours: Tour[];
  byTour: Map<string, Conflict[]>;
  onOpen: (id: string) => void;
  onAdd: (day: string) => void;
}) {
  const todayStr = today();
  const weeks: string[][] = [];
  for (let i = 0; i < props.days.length; i += 7) weeks.push(props.days.slice(i, i + 7));

  return (
    <div className="month">
      <div className="month-head">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      {weeks.map((week) => {
        const first = week[0]!;
        const last = week[6]!;
        const inWeek = props.tours
          .filter((t) => t.startDate <= last && t.endDate >= first)
          .map((t) => ({ t, s: t.startDate < first ? first : t.startDate, e: t.endDate > last ? last : t.endDate }));
        const rows = lanes(inWeek.map((x) => ({ ...x.t, startDate: x.s, endDate: x.e })));
        return (
          <div key={first} className="month-week" style={{ ['--lanes' as string]: rows.length }}>
            {week.map((d) => (
              <button
                key={d}
                className={`month-day ${d.startsWith(props.month) ? '' : 'other'} ${d === todayStr ? 'today' : ''} ${
                  sinceMonday(d) >= 5 ? 'weekend' : ''
                }`}
                onClick={() => props.onAdd(d)}
                title={`Add a tour starting ${d}`}
              >
                <span>{Number(d.slice(8))}</span>
              </button>
            ))}
            {rows.map((row, r) =>
              row.map((seg) => {
                const t = props.tours.find((x) => x.id === seg.id)!;
                const c = props.byTour.get(t.id);
                const col = daysBetween(first, seg.startDate);
                const span = daysBetween(seg.startDate, seg.endDate) + 1;
                return (
                  <button
                    key={t.id}
                    className={`month-bar status-${t.status} ${c ? 'has-conflict' : ''} ${
                      t.startDate < first ? 'cont-left' : ''
                    } ${t.endDate > last ? 'cont-right' : ''}`}
                    style={{ left: `calc(${(col / 7) * 100}% + 2px)`, width: `calc(${(span / 7) * 100}% - 4px)`, ['--lane' as string]: r }}
                    onClick={() => props.onOpen(t.id)}
                    title={`${t.reference} · ${t.clientName} · ${t.pax} pax\n${t.startDate} → ${t.endDate}${
                      c ? `\n⚠ ${c.map((x) => x.message).join('\n⚠ ')}` : ''
                    }`}
                  >
                    {c && '⚠ '}
                    {t.clientName}
                    <small> · {t.pax}</small>
                  </button>
                );
              }),
            )}
          </div>
        );
      })}
    </div>
  );
}
