import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router';
import { Api } from '../api';
import { Empty, STATUS_LABEL, StatusBadge } from '../components/ui';
import { formatDate, nights, today } from '../dates';
import { NewTourModal } from './NewTour';

export function ToursPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [when, setWhen] = useState<'upcoming' | 'all'>('upcoming');
  const [creating, setCreating] = useState(false);
  const query = useDeferredValue(q);

  const params = { q: query || undefined, status: status || undefined, from: when === 'upcoming' ? today() : undefined };
  const tours = useQuery({ queryKey: ['tours', params], queryFn: () => Api.tours(params) });
  const list = tours.data?.data ?? [];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Tours</h1>
          <p className="muted">{tours.data ? `${tours.data.total} found` : ' '}</p>
        </div>
        <div className="toolbar">
          <input type="search" placeholder="Search name, reference, phone…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="">Any status</option>
            {Object.entries(STATUS_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <select value={when} onChange={(e) => setWhen(e.target.value as 'upcoming' | 'all')} aria-label="When">
            <option value="upcoming">Current &amp; upcoming</option>
            <option value="all">All dates</option>
          </select>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            + New tour
          </button>
        </div>
      </header>

      {tours.isSuccess && list.length === 0 ? (
        <Empty>No tours match.</Empty>
      ) : (
        <div className="panel table-wrap">
          <table className="table table-cards">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Client</th>
                <th className="num">Pax</th>
                <th>Dates</th>
                <th className="num">Nights</th>
                <th>Plan</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id}>
                  <td data-label="Reference">
                    <Link to={`/tours/${t.id}`} className="mono">
                      {t.reference}
                    </Link>
                  </td>
                  <td data-label="Client" className="card-title">
                    <Link to={`/tours/${t.id}`}>{t.clientName}</Link>
                  </td>
                  <td data-label="Pax" className="num">{t.pax}</td>
                  <td data-label="Dates">
                    {formatDate(t.startDate)} → {formatDate(t.endDate)}
                  </td>
                  <td data-label="Nights" className="num">{nights(t.startDate, t.endDate)}</td>
                  <td data-label="Plan">{t.itemCount ? `${t.itemCount} entries` : <span className="muted">Not planned</span>}</td>
                  <td data-label="Status">
                    <StatusBadge status={t.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <NewTourModal onClose={() => setCreating(false)} />}
    </div>
  );
}
