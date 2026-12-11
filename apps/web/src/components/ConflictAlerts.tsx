import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Api, type Conflict } from '../api';
import { addDays, formatDate, today } from '../dates';
import { useIsNarrow } from '../hooks';
import { CONFLICT_LABEL } from './ui';

/** Balloons cover conflicts from a month back to a year ahead (the API allows at most 400 days). */
const PAST_DAYS = 30;
const WINDOW_DAYS = 399;
/** How many balloons show before the rest fold into a stack behind them (fewer on phones, to keep the page usable). */
const VISIBLE = 3;
const VISIBLE_NARROW = 1;

export const conflictKey = (c: Conflict) =>
  [c.code, c.tourId, c.itemId, c.assignmentId, c.relatedTourId, c.relatedItemId, c.resourceId].map((v) => v ?? '').join('|');

/** Every open conflict across the schedule. Shared by the balloons and the nav badge, refreshed every 30 s. */
export function useOpenConflicts() {
  const from = addDays(today(), -PAST_DAYS);
  const to = addDays(from, WINDOW_DAYS);
  const conflicts = useQuery({
    queryKey: ['conflicts', 'open', { from, to }],
    queryFn: () => Api.conflicts(from, to),
    refetchInterval: 30_000,
  });
  const tours = useQuery({
    queryKey: ['tours', { from, to }],
    queryFn: () => Api.tours({ from, to }),
    enabled: (conflicts.data?.conflicts.length ?? 0) > 0,
  });
  const tourById = new Map((tours.data?.data ?? []).map((t) => [t.id, t]));
  return { conflicts: conflicts.data?.conflicts ?? [], tourById, loaded: conflicts.isSuccess };
}

/**
 * Notification balloons, one per open schedule conflict. They cannot be dismissed: each one stays until the
 * conflict itself is gone (dates changed, entry moved, tour cancelled...). The stack can be minimised to a pill,
 * and opens again by itself when a new conflict appears.
 */
export function ConflictAlerts() {
  const { conflicts, tourById, loaded } = useOpenConflicts();
  const location = useLocation();
  const narrow = useIsNarrow();
  const [minimised, setMinimised] = useState(() => sessionStorage.getItem('conflicts-minimised') === '1');
  const [showAll, setShowAll] = useState(false);
  const [resolved, setResolved] = useState<{ key: string; label: string }[]>([]);
  const seen = useRef<Set<string> | null>(null);

  const setMinimisedSaved = (v: boolean) => {
    sessionStorage.setItem('conflicts-minimised', v ? '1' : '0');
    setMinimised(v);
  };

  const keys = conflicts.map(conflictKey).join('\n');
  useEffect(() => {
    if (!loaded) return;
    const now = new Set(keys ? keys.split('\n') : []);
    const before = seen.current;
    seen.current = now;
    if (!before) return; // first load: nothing is "new" or "resolved" yet
    if ([...now].some((k) => !before.has(k))) setMinimisedSaved(false);
    const gone = [...before].filter((k) => !now.has(k));
    if (gone.length === 0) return;
    const label = gone.length === 1 ? 'Conflict resolved' : `${gone.length} conflicts resolved`;
    const key = `${Date.now()}`;
    setResolved((r) => [...r, { key, label }]);
    setTimeout(() => setResolved((r) => r.filter((x) => x.key !== key)), 4000);
  }, [keys, loaded]);

  if (conflicts.length === 0 && resolved.length === 0) return null;

  // Keep the server's order, but move the open tour's own conflicts to the end: that page already lists them.
  const openTourId = location.pathname.match(/^\/tours\/([^/]+)/)?.[1];
  const ordered = [...conflicts].sort((a, b) => Number(a.tourId === openTourId) - Number(b.tourId === openTourId));
  const shown = showAll ? ordered : ordered.slice(0, narrow ? VISIBLE_NARROW : VISIBLE);
  const hidden = ordered.length - shown.length;

  return (
    <div className="alerts" role="region" aria-label="Schedule conflicts" aria-live="polite">
      {resolved.map((r) => (
        <div key={r.key} className="balloon balloon-ok">
          ✓ {r.label}
        </div>
      ))}
      {conflicts.length > 0 &&
        (minimised ? (
          <button className="alerts-pill" onClick={() => setMinimisedSaved(false)}>
            ⚠ {conflicts.length} {conflicts.length === 1 ? 'conflict' : 'conflicts'}
          </button>
        ) : (
          <>
            <div className="alerts-head">
              <strong>
                ⚠ {conflicts.length} open {conflicts.length === 1 ? 'conflict' : 'conflicts'}
              </strong>
              <span className="alerts-actions">
                {(hidden > 0 || showAll) && (
                  <button className="link" onClick={() => setShowAll(!showAll)}>
                    {showAll ? 'Show fewer' : `Show all`}
                  </button>
                )}
                <button className="link" onClick={() => setMinimisedSaved(true)}>
                  Minimise
                </button>
              </span>
            </div>
            <div className={`alerts-stack ${showAll ? 'all' : ''} ${hidden > 0 ? 'peek' : ''}`}>
              {shown.map((c) => {
                const t = tourById.get(c.tourId);
                return (
                  <Link key={conflictKey(c)} to={`/tours/${c.tourId}`} className="balloon">
                    <span className="balloon-kind">{CONFLICT_LABEL[c.code]}</span>
                    {t && (
                      <span className="balloon-tour">
                        {t.clientName} · {formatDate(t.startDate)}
                      </span>
                    )}
                    <span className="balloon-msg">{c.message}</span>
                    <span className="balloon-go">{c.tourId === openTourId ? 'Shown on this page' : 'Open tour →'}</span>
                  </Link>
                );
              })}
            </div>
            {hidden > 0 && (
              <button className="alerts-more" onClick={() => setShowAll(true)}>
                + {hidden} more
              </button>
            )}
          </>
        ))}
    </div>
  );
}
