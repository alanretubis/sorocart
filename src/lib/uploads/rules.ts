// Shared by the browser and the server. SVG is left out on purpose: it can carry scripts.
export const UPLOAD_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' } as const;
export type UploadType = keyof typeof UPLOAD_TYPES;
export const MAX_UPLOAD_MB = 5;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

export const isUploadType = (value: unknown): value is UploadType => typeof value === 'string' && Object.hasOwn(UPLOAD_TYPES, value);

export const TYPE_MESSAGE = 'Choose a JPG, PNG, WebP or GIF picture.';
export const SIZE_MESSAGE = `Choose a picture of ${MAX_UPLOAD_MB} MB or less.`;

export interface UploadView { id: string; name: string; url: string; size: number }
