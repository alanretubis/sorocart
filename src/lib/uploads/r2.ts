import { createHash, createHmac } from 'node:crypto';

export interface R2Config { endpoint: string; accessKeyId: string; secretAccessKey: string; bucket: string; publicUrl: string }

// File storage settings, or null until all of them are set. R2_TEST_ENDPOINT points the browser tests at a local
// stand-in and is honoured only on a loopback address.
export function r2Config(env: Record<string, string | undefined> = process.env): R2Config | null {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL, R2_TEST_ENDPOINT } = env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET || !R2_PUBLIC_URL) return null;
  const local = R2_TEST_ENDPOINT && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(R2_TEST_ENDPOINT) ? R2_TEST_ENDPOINT : null;
  return {
    endpoint: local ?? `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, bucket: R2_BUCKET, publicUrl: R2_PUBLIC_URL.replace(/\/+$/, ''),
  };
}

const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();
const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// A link that allows one method on one object until it expires (AWS Signature Version 4 in the query, which R2 speaks).
// Every header in `headers` is signed, so a request with another type or length is refused by storage.
export function presign(
  config: Pick<R2Config, 'endpoint' | 'accessKeyId' | 'secretAccessKey' | 'bucket'>,
  { method, key, seconds, now, headers = {}, region = 'auto' }: { method: 'PUT' | 'HEAD' | 'DELETE'; key: string; seconds: number; now: Date; headers?: Record<string, string>; region?: string },
): string {
  const { host } = new URL(config.endpoint);
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = stamp.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const signed: [string, string][] = Object.entries({ ...headers, host }).map(([k, v]): [string, string] => [k.toLowerCase(), v.trim()]).sort(([a], [b]) => (a < b ? -1 : 1));
  const names = signed.map(([k]) => k).join(';');
  const path = `/${[config.bucket, ...key.split('/')].map(encode).join('/')}`;
  const query = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'], ['X-Amz-Credential', `${config.accessKeyId}/${scope}`], ['X-Amz-Date', stamp],
    ['X-Amz-Expires', String(seconds)], ['X-Amz-SignedHeaders', names],
  ].map(([k, v]) => `${k}=${encode(v)}`).join('&');
  const request = [method, path, query, ...signed.map(([k, v]) => `${k}:${v}`), '', names, 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, createHash('sha256').update(request).digest('hex')].join('\n');
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${config.secretAccessKey}`, day), region), 's3'), 'aws4_request');
  return `${config.endpoint}${path}?${query}&X-Amz-Signature=${hmac(signingKey, toSign).toString('hex')}`;
}

const TIMEOUT_MS = 10_000;

// The stored object's size and type, or null when it is not there.
export async function headObject(config: R2Config, key: string): Promise<{ size: number; contentType: string | null } | null> {
  const response = await fetch(presign(config, { method: 'HEAD', key, seconds: 60, now: new Date() }), { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`File storage answered ${response.status}`);
  return { size: Number(response.headers.get('content-length')), contentType: response.headers.get('content-type') };
}

// Deleting an object that is already gone also succeeds.
export async function deleteObject(config: R2Config, key: string): Promise<void> {
  const response = await fetch(presign(config, { method: 'DELETE', key, seconds: 60, now: new Date() }), { method: 'DELETE', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok && response.status !== 404) throw new Error(`File storage answered ${response.status}`);
}
