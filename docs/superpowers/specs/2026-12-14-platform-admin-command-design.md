# Platform admins added by a one-time command

Status: draft for owner approval (2026-12-14).

## Why

Platform admin wallets are listed today in the `PLATFORM_ADMIN_WALLETS` server setting (`src/lib/platformAdmin/access.ts`). The owner does not want admin wallets kept in deploy configuration, docs or commits. Admins should be granted by a one-time command run on the server.

## Goals

- An admin is an existing Stellar wallet. The command takes that wallet's public address; it never creates keys and never asks for a secret key.
- Admins keep signing in with their wallet, as today (no username or password).
- The admin list lives in the database, so nothing about admins is in the repo, docs, commits or environment files.

## Non-goals

- No admin password sign-in and no second factor (owner decision, 2026-12-14).
- No in-app page for managing admins in this change; the command is the only way to add or remove one.

## Design

- **Table** `PlatformAdmin { wallet String @id, createdAt DateTime @default(now()), note String? }`.
- **Commands**, run inside the app container on the server against its own database:
  - `npm run admin:add -- G… [--note "…"]`: checks the value is a valid Stellar public key (`StrKey.isValidEd25519PublicKey`), adds it, and prints a confirmation. Running it again for the same wallet changes nothing and says so.
  - `npm run admin:remove -- G…`: removes the wallet and refuses to remove the last remaining admin.
  - `npm run admin:list`: prints the admin wallets and when each was added.
  - Each add or remove writes a `PlatformAdminAudit` row with actor `cli`.
- **Access check:** `requirePlatformAdmin` admits a session wallet that is in the `PlatformAdmin` table.
- **Transition:** for one release, a wallet in `PLATFORM_ADMIN_WALLETS` is still admitted, and the server logs a warning that the setting is deprecated, telling the operator to run `admin:add` instead. The following release removes the setting. `.env.example` and `docker-compose.yml` stop listing it.
- **Tests:** Jest for the command (valid, invalid, duplicate, remove-last) and for the access check (table, legacy env, neither). The browser tests seed their admin wallet through the table instead of the env.

## Rollout

A new table only, so no data is at risk. It goes through the usual schema step: back up, review the diff, and get owner approval. It ships on its own branch after `feature/multi-store-handles` merges. After deploy, the operator runs `admin:add` for each admin, checks `admin:list`, then removes `PLATFORM_ADMIN_WALLETS` from the environment.

## Approaches considered

1. **Database table plus a command** (chosen): no admin data in config, and the server is the only place to change admins.
2. **Keep the env setting and use a secrets manager:** no code change, but the wallet stays in deploy configuration, which the owner wants to avoid.
3. **Admin page to manage admins:** convenient, but it widens the attack surface, and it was not asked for.
