'use client';

import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { MAX_UPLOAD_MB, UPLOAD_TYPES, type UploadView } from '@/lib/uploads/rules';
import { useUploadsOnScreen } from './UploadsProvider';

const formatSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

// Upload a picture or choose one uploaded before. `describedBy` is the id of the label of the field it
// fills, read out after the button's name. Shows nothing where uploads are
// not available, so the address field stays the only way.
export function PicturePicker({ describedBy, onSelect }: { describedBy: string; onSelect: (url: string) => void }) {
  const pictures = useUploadsOnScreen();
  const file = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'upload' | string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!pictures?.enabled) return null;

  const run = async (what: string, work: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.'); } finally { setBusy(null); }
  };
  const use = (picture: UploadView) => { onSelect(picture.url); setOpen(false); };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (busy) return; setOpen(next); setError(null); setConfirming(null); }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="mt-2 h-auto whitespace-normal text-left" aria-describedby={describedBy}>Upload or choose a picture</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl">
        <DialogHeader>
          <DialogTitle>Your pictures</DialogTitle>
          <DialogDescription>{`JPG, PNG, WebP or GIF, up to ${MAX_UPLOAD_MB} MB each. Pictures are public.`}</DialogDescription>
        </DialogHeader>
        <input ref={file} type="file" accept={Object.keys(UPLOAD_TYPES).join(',')} aria-label="Picture file" className="sr-only" tabIndex={-1}
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            // So the same file can be chosen again after a failure.
            event.target.value = '';
            if (chosen) void run('upload', async () => { use(await pictures.upload(chosen)); });
          }} />
        <Button type="button" className="justify-self-start" disabled={busy !== null} aria-busy={busy === 'upload' || undefined} onClick={() => file.current?.click()}>
          {busy === 'upload' ? 'Uploading…' : 'Upload a picture'}
        </Button>
        {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
        {pictures.uploads.length === 0 ? <p className="text-sm text-muted-foreground">No pictures yet.</p> : (
          <ul aria-label="Uploaded pictures" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {pictures.uploads.map((picture) => (
              <li key={picture.id} className="grid min-w-0 content-start gap-2 rounded-lg border p-2 text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element -- the storage host is known only at deployment */}
                <img src={picture.url} alt="" loading="lazy" className="aspect-[4/3] w-full rounded bg-muted object-contain" />
                <span className="break-words">{picture.name} <span className="text-muted-foreground">{formatSize(picture.size)}</span></span>
                {confirming === picture.id ? (
                  <>
                    <span>It will disappear wherever it is used.</span>
                    <span className="flex flex-wrap gap-1">
                      <Button type="button" size="sm" className="bg-red-700 text-white hover:bg-red-800" aria-label={`Delete ${picture.name} for good`} disabled={busy !== null}
                        onClick={() => { void run(picture.id, async () => { await pictures.remove(picture.id); setConfirming(null); }); }}>{busy === picture.id ? 'Deleting…' : 'Delete'}</Button>
                      <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => setConfirming(null)}>Keep</Button>
                    </span>
                  </>
                ) : (
                  <span className="flex flex-wrap gap-1">
                    <Button type="button" size="sm" aria-label={`Use ${picture.name}`} disabled={busy !== null} onClick={() => use(picture)}>Use</Button>
                    <Button type="button" size="sm" variant="outline" aria-label={`Delete ${picture.name}`} disabled={busy !== null} onClick={() => setConfirming(picture.id)}>Delete</Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
