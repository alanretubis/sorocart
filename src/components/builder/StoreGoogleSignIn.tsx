'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ownerFetch } from '@/lib/ownerFetch';

interface Settings {
  configured: boolean;
  enabled: boolean;
  canConfigure: boolean;
  clientId: string | null;
  redirectUri: string;
}

const path = '/api/store/google-sign-in';

// storeId names the store (null: the owner's first store): in the query for GET, in the body otherwise.
async function requestSettings(accountId: string, method: 'GET' | 'PUT' | 'DELETE', storeId: string | null, signal?: AbortSignal, credentials?: { clientId: string; clientSecret: string }): Promise<Settings> {
  const store = storeId ? { storeId } : {};
  const payload = method === 'GET' ? null : { ...(credentials ?? {}), ...store };
  const hasBody = payload !== null && Object.keys(payload).length > 0;
  const url = method === 'GET' && storeId ? `${path}?storeId=${encodeURIComponent(storeId)}` : path;
  const response = await ownerFetch(accountId, url, {
    method, signal, cache: 'no-store',
    ...(hasBody && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
  });
  if (response.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Could not load Google sign-in settings.');
  return data as Settings;
}

// accountId: the account the store belongs to.
export function StoreGoogleSignIn({ accountId, storeId = null }: { accountId: string; storeId?: string | null }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void requestSettings(accountId, 'GET', storeId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setSettings(result);
      setClientId(result.clientId ?? '');
    }).catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [accountId, attempt, storeId]);

  async function update(method: 'PUT' | 'DELETE') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await requestSettings(accountId, method, storeId, undefined, method === 'PUT' ? { clientId, clientSecret } : undefined);
      setSettings(result);
      setClientId(result.clientId ?? '');
      setClientSecret('');
      setRemoving(false);
      setNotice(method === 'PUT' ? 'Google sign-in settings saved.' : 'Google sign-in turned off for this store.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Google sign-in settings.');
    } finally { setBusy(false); }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void update('PUT');
  }

  if (!settings) return error ? (
    <div className="grid gap-3">
      <Alert variant="destructive">{error}</Alert>
      <Button type="button" variant="outline" onClick={() => { setError(''); setAttempt((value) => value + 1); }}>Try again</Button>
    </div>
  ) : <p role="status">Loading Google sign-in settings…</p>;

  return (
    <section className="grid gap-4">
      <div>
        <h3 className="font-semibold">Google sign-in</h3>
        <p className="mt-1 text-sm text-muted-foreground">{settings.enabled ? 'Available to shoppers on your published store.' : 'Off for this store.'} Changes take effect when saved.</p>
      </div>
      <p className="text-sm">Create an OAuth client of type Web application in Google Cloud. Add this URL to its authorized redirect URIs.</p>
      <div className="grid gap-2">
        <Label htmlFor="google-redirect-uri">Authorized redirect URI</Label>
        <div className="flex flex-wrap gap-2">
          <Input id="google-redirect-uri" readOnly value={settings.redirectUri} className="min-w-0 flex-1" />
          <Button type="button" variant="outline" onClick={() => {
            if (!navigator.clipboard) { setNotice('Select the callback URL to copy it.'); return; }
            void navigator.clipboard.writeText(settings.redirectUri).then(() => setNotice('Callback URL copied.')).catch(() => setNotice('Select the callback URL to copy it.'));
          }}>Copy URL</Button>
        </div>
      </div>
      {settings.canConfigure ? (
        <form onSubmit={save} className="grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="google-client-id">Google client ID</Label>
            <Input id="google-client-id" value={clientId} onChange={(event) => setClientId(event.target.value)} maxLength={255} required autoComplete="off" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="google-client-secret">Google client secret</Label>
            <Input id="google-client-secret" type="password" value={clientSecret} onChange={(event) => setClientSecret(event.target.value)}
              placeholder={settings.configured ? 'Enter a secret to update credentials' : undefined} maxLength={512} required autoComplete="new-password" />
          </div>
          <div><Button type="submit" disabled={busy || removing}>{busy ? 'Saving…' : 'Save Google credentials'}</Button></div>
        </form>
      ) : <Alert>Ask your SoroCart administrator to enable credential storage.</Alert>}
      {(settings.enabled || settings.configured) && (
        <div className="flex flex-wrap items-center gap-2">
          {removing ? (
            <>
              <p className="w-full text-sm">Disable Google sign-in and discard the store’s saved credentials?</p>
              <Button type="button" variant="destructive" disabled={busy} onClick={() => { void update('DELETE'); }}>Confirm turn off</Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setRemoving(false)}>Cancel</Button>
            </>
          ) : <Button type="button" variant="outline" disabled={busy} onClick={() => setRemoving(true)}>Turn off Google sign-in</Button>}
        </div>
      )}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {error && <Alert variant="destructive">{error}</Alert>}
    </section>
  );
}
