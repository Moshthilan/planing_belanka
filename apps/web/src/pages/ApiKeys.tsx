import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useOutletContext } from 'react-router';
import { Api, type Me } from '../api';
import { ErrorNote, Field, Modal } from '../components/ui';

export function ApiKeysPage() {
  const me = useOutletContext<Me>();
  const qc = useQueryClient();
  const keys = useQuery({ queryKey: ['api-keys'], queryFn: Api.apiKeys, enabled: me.role === 'admin' });
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  if (me.role !== 'admin') return <div className="page">Only administrators can manage API keys.</div>;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>API keys</h1>
          <p className="muted">
            For other apps that read or update the schedule. Send as <code>Authorization: Bearer &lt;key&gt;</code>. See the{' '}
            <a href="/api/docs" target="_blank" rel="noreferrer">
              API docs
            </a>
            .
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          + New key
        </button>
      </header>

      {created && (
        <div className="panel panel-ok">
          <strong>Copy this key now. It will not be shown again.</strong>
          <div className="key-box">
            <code>{created}</code>
            <button className="btn btn-small" onClick={() => navigator.clipboard.writeText(created)}>
              Copy
            </button>
          </div>
        </div>
      )}

      <div className="panel table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Key</th>
              <th>Scopes</th>
              <th>Last used</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {keys.data?.map((k) => (
              <tr key={k.id} className={k.revokedAt ? 'inactive' : ''}>
                <td>{k.name}</td>
                <td className="mono">{k.prefix}…</td>
                <td>{k.scopes.join(', ')}</td>
                <td>{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString('en-GB') : 'Never'}</td>
                <td className="num">
                  {k.revokedAt ? (
                    <span className="muted">Revoked</span>
                  ) : (
                    <button
                      className="btn btn-small btn-danger-ghost"
                      onClick={async () => {
                        if (!confirm(`Revoke "${k.name}"? Apps using it will stop working.`)) return;
                        await Api.revokeApiKey(k.id);
                        await qc.invalidateQueries({ queryKey: ['api-keys'] });
                      }}
                    >
                      Revoke
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {creating && (
        <NewKeyModal
          onClose={() => setCreating(false)}
          onCreated={async (key) => {
            setCreated(key);
            setCreating(false);
            await qc.invalidateQueries({ queryKey: ['api-keys'] });
          }}
        />
      )}
    </div>
  );
}

function NewKeyModal({ onClose, onCreated }: { onClose: () => void; onCreated: (key: string) => void }) {
  const [name, setName] = useState('');
  const [write, setWrite] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal title="New API key" onClose={onClose}>
      <form
        className="form-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const res = await Api.createApiKey(name, write ? ['read', 'write'] : ['read']);
            onCreated(res.key);
          } catch (err) {
            setError(err);
          }
        }}
      >
        <Field label="Which app is this for?" full>
          <input required autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Public website" />
        </Field>
        <label className="check field-full">
          <input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} /> Allow changes (otherwise read-only)
        </label>
        <div className="field-full">
          <ErrorNote error={error} />
          <div className="actions">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary">Create key</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
