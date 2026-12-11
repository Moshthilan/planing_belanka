import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useOutletContext } from 'react-router';
import { Api, type Me, type User } from '../api';
import { ErrorNote, Field, Modal } from '../components/ui';

export function UsersPage() {
  const me = useOutletContext<Me>();
  const users = useQuery({ queryKey: ['users'], queryFn: Api.users, enabled: me.role === 'admin' });
  const [editing, setEditing] = useState<User | 'new' | null>(null);

  if (me.role !== 'admin') return <div className="page">Only administrators can manage users.</div>;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Users</h1>
          <p className="muted">Staff can manage tours, plans and resources. Admins can also manage users and API keys.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          + Add user
        </button>
      </header>
      <div className="panel table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.data?.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'inactive'}>
                <td>
                  <strong>{u.name}</strong> {u.id === me.id && <span className="muted">(you)</span>}
                </td>
                <td>{u.email}</td>
                <td>{u.role === 'admin' ? 'Admin' : 'Staff'}</td>
                <td>{u.active ? 'Active' : 'Disabled'}</td>
                <td className="num">
                  <button className="btn btn-small" onClick={() => setEditing(u)}>
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <UserModal user={editing === 'new' ? undefined : editing} isSelf={editing !== 'new' && editing.id === me.id} onClose={() => setEditing(null)} />}
    </div>
  );
}

function UserModal({ user, isSelf, onClose }: { user?: User; isSelf: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    name: user?.name ?? '',
    email: user?.email ?? '',
    role: user?.role ?? ('staff' as 'admin' | 'staff'),
    active: user?.active ?? true,
    password: '',
  });
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (user) {
        await Api.updateUser(user.id, {
          name: v.name,
          role: v.role,
          active: v.active,
          ...(v.password ? { password: v.password } : {}),
        });
      } else {
        await Api.createUser({ name: v.name, email: v.email, role: v.role, password: v.password });
      }
      await qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  const remove = async () => {
    if (!user || !confirm(`Delete ${user.name}? To keep their history, disable the account instead.`)) return;
    try {
      await Api.deleteUser(user.id);
      await qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal title={user ? `Edit ${user.name}` : 'Add user'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Name" full>
          <input required autoFocus value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        </Field>
        <Field label="Email" full>
          <input type="email" required disabled={!!user} value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
        </Field>
        <Field label="Role">
          <select value={v.role} disabled={isSelf} onChange={(e) => setV({ ...v, role: e.target.value as 'admin' | 'staff' })}>
            <option value="staff">Staff</option>
            <option value="admin">Admin</option>
          </select>
        </Field>
        <Field label={user ? 'New password' : 'Password'} hint={user ? 'Leave empty to keep the current one' : 'At least 8 characters'}>
          <input type="password" autoComplete="new-password" minLength={8} required={!user} value={v.password}
            onChange={(e) => setV({ ...v, password: e.target.value })} />
        </Field>
        {user && !isSelf && (
          <label className="check field-full">
            <input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Account active
          </label>
        )}
        <div className="field-full">
          <ErrorNote error={error} />
          <div className="actions">
            {user && !isSelf && (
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
