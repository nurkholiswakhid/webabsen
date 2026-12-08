# Web Absen

Development scaffold for the single-company modular monolith described in `docs/`.
No attendance, authentication, or master-data features are implemented yet.

## Requirements

- Node.js `22.x` (minimum `22.12.0`)
- Corepack with pnpm `9.15.0`
- Docker Engine with Compose, for the local PostgreSQL 17 service

The repository pins pnpm through `package.json` and selects Node 22 through `.nvmrc`.

## Local setup

1. Copy `.env.compose.example` to `.env.compose`, then set unique local passwords.
2. Copy `.env.example` to `.env`; use the same local DB passwords as `.env.compose`.
   Generate fresh 32-byte hexadecimal values for `AUTH_HASH_PEPPER`, `PHOTO_KEK`,
   `TOTP_KEK`, and `CHECKPOINT_HMAC_KEY`.
3. Install packages and start PostgreSQL:

   ```sh
   corepack pnpm install
   docker compose --env-file .env.compose -f compose.dev.yaml up -d postgres
   ```

   PostgreSQL 17 is published only on loopback port `5433` so it does not conflict
   with a host PostgreSQL installation on `5432`.

4. Apply the versioned schema and run its rollback-only integrity checks:

   ```sh
   corepack pnpm db:migrate
   corepack pnpm db:validate
   ```

The local database init script creates separate runtime, migrator, retention, and
compliance-test roles/databases.

5. Start the frontend and API in separate terminals:

   ```sh
   corepack pnpm dev:web
   corepack pnpm dev:api
   ```

The development login page includes a **Buka pratinjau antarmuka** panel for
inspecting each role. Preview sessions are stored only in browser session state
and are never available in production builds.

The initial migration seeds only the two hash-chain genesis heads. Company, staff,
site, and other operational records are created through the one-time installer; no
demo credentials or business records are installed.

## Validation

```sh
corepack pnpm typecheck
corepack pnpm test
corepack pnpm db:validate
corepack pnpm build
corepack pnpm test:e2e
```

The worker entrypoint is intentionally idle until background jobs are specified.
