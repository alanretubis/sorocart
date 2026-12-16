'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ownerFetch } from '@/lib/ownerFetch';
import { MAX_UPLOAD_BYTES, SIZE_MESSAGE, TYPE_MESSAGE, isUploadType, type UploadView } from '@/lib/uploads/rules';

const UPLOAD_FAILED = "Couldn't upload the picture. Please try again.";
const DELETE_FAILED = "Couldn't delete the picture. Please try again.";

export interface Uploads {
  // Whether this deployment has file storage; false until known, so nothing is offered that cannot work.
  enabled: boolean;
  uploads: UploadView[];
  load: () => void;
  upload: (file: File) => Promise<UploadView>;
  remove: (id: string) => Promise<void>;
}

const Context = createContext<Uploads | null>(null);
export const useUploads = (): Uploads | null => useContext(Context);

async function read(response: Response, fallback: string): Promise<Record<string, unknown>> {
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(response.status < 500 && typeof data?.error === 'string' ? data.error : fallback);
  return data ?? {};
}
// A network failure rejects with the browser's own words; show ours.
const guarded = async <T,>(work: () => Promise<T>, fallback: string): Promise<T> => {
  try { return await work(); } catch (error) { throw error instanceof TypeError ? new Error(fallback) : error; }
};

// The store's pictures for every image field on the page. Read when the first image field shows. Keyed by account and
// store, so switching either starts again.
export function UploadsProvider({ accountId, storeId, children }: { accountId: string; storeId: string | null; children: React.ReactNode }) {
  const [enabled, setEnabled] = useState(false);
  const [uploads, setUploads] = useState<UploadView[]>([]);
  const scope = `${accountId}|${storeId ?? ''}`;
  const current = useRef(scope);
  current.current = scope;
  const asked = useRef<string | null>(null);

  const load = useCallback(() => {
    if (asked.current === scope) return;
    asked.current = scope;
    setEnabled(false);
    setUploads([]);
    void (async () => {
      try {
        const data = await read(await ownerFetch(accountId, `/api/store/uploads${storeId ? `?storeId=${encodeURIComponent(storeId)}` : ''}`), UPLOAD_FAILED);
        if (current.current !== scope) return;
        setEnabled(data.enabled === true);
        setUploads(Array.isArray(data.uploads) ? data.uploads as UploadView[] : []);
      } catch { if (asked.current === scope) asked.current = null; }
    })();
  }, [accountId, storeId, scope]);

  const upload = useCallback((file: File) => guarded(async () => {
    if (!isUploadType(file.type)) throw new Error(TYPE_MESSAGE);
    if (file.size > MAX_UPLOAD_BYTES) throw new Error(SIZE_MESSAGE);
    const started = await read(await ownerFetch(accountId, '/api/store/uploads', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(storeId ? { storeId } : {}), name: file.name, contentType: file.type, size: file.size }),
    }), UPLOAD_FAILED) as { id: string; uploadUrl: string };
    // Straight to storage, without our cookies.
    const sent = await fetch(started.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file, credentials: 'omit' });
    if (!sent.ok) throw new Error(UPLOAD_FAILED);
    const { upload: stored } = await read(await ownerFetch(accountId, `/api/store/uploads/${started.id}`, { method: 'POST' }), UPLOAD_FAILED) as { upload: UploadView };
    if (current.current === scope) setUploads((list) => [stored, ...list]);
    return stored;
  }, UPLOAD_FAILED), [accountId, storeId, scope]);

  const remove = useCallback((id: string) => guarded(async () => {
    await read(await ownerFetch(accountId, `/api/store/uploads/${id}`, { method: 'DELETE' }), DELETE_FAILED);
    if (current.current === scope) setUploads((list) => list.filter((u) => u.id !== id));
  }, DELETE_FAILED), [accountId, scope]);

  const value = useMemo(() => ({ enabled, uploads, load, upload, remove }), [enabled, uploads, load, upload, remove]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

// Asks for the pictures once an image field is on screen.
export function useUploadsOnScreen(): Uploads | null {
  const uploads = useUploads();
  const load = uploads?.load;
  useEffect(() => { load?.(); }, [load]);
  return uploads;
}
