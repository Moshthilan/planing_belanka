import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Api, type Resource, type ResourceType } from '../api';
import { Empty, ErrorNote, Field, Modal } from '../components/ui';

const TYPE_LABEL: Record<ResourceType, string> = { guide: 'Guide', driver: 'Driver', vehicle: 'Vehicle', other: 'Other' };

export function ResourcesPage() {
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Resource | 'new' | null>(null);
  const list = useQuery({ queryKey: ['resources', showInactive], queryFn: () => Api.resources(showInactive) });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Guides &amp; vehicles</h1>
          <p className="muted">Anything that can only be on one tour at a time. Booking one on overlapping tours raises a warning.</p>
        </div>
        <div className="toolbar">
          <label className="check">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive
          </label>
          <button className="btn btn-primary" onClick={() => setEditing('new')}>
            + Add
          </button>
        </div>
      </header>
      {list.isSuccess && list.data.length === 0 ? (
        <Empty>No guides, drivers or vehicles yet.</Empty>
      ) : (
        <div className="panel table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Phone</th>
                <th>Notes</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data?.map((r) => (
                <tr key={r.id} className={r.active ? '' : 'inactive'}>
                  <td>
                    <strong>{r.name}</strong> {!r.active && <span className="badge">Inactive</span>}
                  </td>
                  <td>{TYPE_LABEL[r.type]}</td>
                  <td>{r.phone ?? '—'}</td>
                  <td className="muted">{r.notes ?? ''}</td>
                  <td className="num">
                    <button className="btn btn-small" onClick={() => setEditing(r)}>
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <ResourceModal resource={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ResourceModal({ resource, onClose }: { resource?: Resource; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    name: resource?.name ?? '',
    type: resource?.type ?? ('driver' as ResourceType),
    phone: resource?.phone ?? '',
    notes: resource?.notes ?? '',
    active: resource?.active ?? true,
  });
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const body = { ...v, phone: v.phone || null, notes: v.notes || null };
      if (resource) await Api.updateResource(resource.id, body);
      else await Api.createResource(body);
      await qc.invalidateQueries({ queryKey: ['resources'] });
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  const remove = async () => {
    if (!resource || !confirm(`Delete ${resource.name}? Their bookings on tours are removed too. To keep history, mark them inactive instead.`)) return;
    await Api.deleteResource(resource.id);
    await qc.invalidateQueries();
    onClose();
  };

  return (
    <Modal title={resource ? `Edit ${resource.name}` : 'Add guide, driver or vehicle'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Name" full hint="For vehicles, include the plate, e.g. Toyota KDH · NB-1234">
          <input required autoFocus value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        </Field>
        <Field label="Type">
          <select value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as ResourceType })}>
            {Object.entries(TYPE_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Phone">
          <input type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
        </Field>
        <Field label="Notes" full>
          <textarea rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />
        </Field>
        <label className="check field-full">
          <input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Active
        </label>
        <div className="field-full">
          <ErrorNote error={error} />
          <div className="actions">
            {resource && (
              <button type="button" className="btn btn-danger-ghost push-left" onClick={remove}>
                Delete
              </button>
            )}
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary">Save</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
