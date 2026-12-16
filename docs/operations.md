# Operations

## Health check

`GET /api/health` answers `200 {"status":"ok","database":"ok"}` while the app can reach its database, and `503` when the database does not answer within 3 seconds. It needs no sign-in and shows nothing else. Point an uptime monitor such as UptimeRobot at `https://YOUR-APP/api/health`, alerting on any status other than 200.

## Logs

Each API request writes one JSON line:

```json
{"time":"2026-12-16T08:00:00.000Z","level":"info","message":"request","requestId":"…","storeId":"…","method":"POST","path":"/api/store/layout","status":200,"ms":41}
```

- `level` is `error` for a 5xx answer, `warn` for a refused 429 and `info` otherwise. An `error` line has the cause: name, code, message and the top of the stack.
- The same `requestId` is in the answer's `X-Request-Id` header. `storeId` is there once the request is known to be about a store.
- Page rendering failures are logged as `page failed`, with the route's pattern.
- Bodies, queries, cookies and network addresses are never logged. Emails, wallets, 8-digit codes and database credentials inside an error's message are blanked.

On Vercel, open the project's **Logs** and search for a request ID or store ID. For Docker, use `docker logs`.

## Rate limits

Counted per network address in fixed ten-minute windows. Over the limit, the answer is 429 with `Retry-After`.

| Requests | Limit |
|---|---|
| Emailed sign-in codes (owner, shopper, adding an email) | 20 |
| Other sign-in steps (wallet, Google, entering a code) | 60 |
| Checkout | 20 |
| Contact form | 5 |
| Newsletter sign-up | 10 |

Change them in `src/lib/rateLimit.ts`. Emailed codes also keep their limits per email address and per store. Counts are in the `RateLimit` table under a keyed hash of the address, and expired rows are deleted as new ones start. If the table cannot be read, requests are let through and the failure is logged.

The address is the last entry of `X-Forwarded-For`. Vercel sets that header itself. **On any other host, run the app behind a proxy that appends the caller's address, and do not expose the app's port:** a direct caller could otherwise invent an address. Behind two proxies, the limit would count the inner proxy as one caller.

`E2E_CLOCK=1` is for browser tests only and turns the limits off for ordinary requests. Never set it on a deployment.

## Production image

```bash
docker build -f Dockerfile.production -t sorocart:REVISION \
  --build-arg NEXT_PUBLIC_SUPPORT_EMAIL=support@example.com .
docker run -d --env-file /secure/path/production.env -p 127.0.0.1:3000:3000 sorocart:REVISION
```

- Build arguments: `NEXT_PUBLIC_STELLAR_NETWORK` (default `testnet`), `NEXT_PUBLIC_STELLAR_HORIZON_URL`, `NEXT_PUBLIC_EMAIL_SIGN_IN`, `NEXT_PUBLIC_SUPPORT_EMAIL`. They are public and built into the browser code. Never pass a secret this way; secrets go in the env file at run time.
- The proxy must pass the browser's `Host` header on unchanged. Writes sent to any address other than `NEXTAUTH_URL` are refused with 403.
- The container runs as a non-root user and has its own health check.
- It never changes the database. Apply schema changes first, from a checkout of the same revision, following [deployment](deployment.md#staging-variables-and-database-check).
