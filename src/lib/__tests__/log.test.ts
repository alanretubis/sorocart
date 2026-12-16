/** @jest-environment node */
import { ApiError, apiRoute } from '@/lib/auth/http';
import { setLogStore } from '@/lib/log';

const lines: Record<string, unknown>[] = [];
beforeEach(() => {
  lines.length = 0;
  const keep = (line: unknown) => { lines.push(JSON.parse(String(line))); };
  jest.spyOn(console, 'log').mockImplementation(keep);
  jest.spyOn(console, 'error').mockImplementation(keep);
});
afterEach(() => jest.restoreAllMocks());
const request = () => new Request('http://localhost/api/x?code=12345678&email=a@b.co', { method: 'POST' });
const send = (handler: () => Promise<Response>) => apiRoute((request: Request) => { void request; return handler(); })(request());

test('each request writes one line, with the id its caller gets, the store, and no query', async () => {
  const response = await send(async () => { setLogStore('s1'); return Response.json({}); });
  expect(lines).toEqual([{ time: expect.any(String), level: 'info', message: 'request', requestId: response.headers.get('X-Request-Id'), storeId: 's1', method: 'POST', path: '/api/x', status: 200, ms: expect.any(Number) }]);
});

test('two requests at once keep their own store', async () => {
  const route = (store: string) => send(async () => { setLogStore(store); await new Promise((r) => setTimeout(r, 5)); return Response.json({}); });
  await Promise.all([route('a'), route('b')]);
  expect(lines.map((l) => l.storeId).sort()).toEqual(['a', 'b']);
});

test('an unexpected failure logs its cause without personal values, and the caller learns nothing', async () => {
  const wallet = `G${'A'.repeat(55)}`;
  const response = await send(async () => {
    throw new Error(`Invalid query { email: "shopper@example.com" }\nFailed for shopper@example.com ${wallet} 12345678 at postgresql://me:pw@db/x`);
  });
  expect([response.status, await response.json()]).toEqual([500, { error: 'Internal Server Error' }]);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ level: 'error', status: 500, error: { name: 'Error', message: 'Failed for [email] [wallet] [code] at postgresql://[credentials]@db/x' } });
  expect(JSON.stringify(lines)).not.toMatch(/shopper@|GAAA|pw@/);
});

test('a refusal is not an error; a limit is a warning with Retry-After', async () => {
  await send(async () => { throw new ApiError(404, 'Not found'); });
  const limited = await send(async () => { throw new ApiError(429, 'Wait', undefined, 30); });
  expect(limited.headers.get('Retry-After')).toBe('30');
  expect(lines.map((l) => [l.level, l.status, l.error])).toEqual([['info', 404, undefined], ['warn', 429, undefined]]);
});
