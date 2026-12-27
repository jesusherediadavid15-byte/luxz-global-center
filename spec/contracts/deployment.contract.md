# Cloudflare Deployment HTTP Contract

**Status**: Active | **Version**: 1.5.0

**Producer**: Cloudflare Worker (`worker/index.ts`) + Static Assets (`dist/`)

**Consumer**: Frontend modules in `public/` and the Cloudflare runtime

## Purpose

Define the observable HTTP surface and environment requirements for deploying LUXZ GLOBAL
CENTER on Cloudflare Workers with Static Assets. Cloudflare Workers is the only serverless
deployment target of the project.

## Preconditions

- Node.js 22.19 or newer with locked dependencies (`npm ci`).
- Frontend built into `dist/` with `npm run build`.
- `wrangler.jsonc` declares `main`, `compatibility_flags: ["nodejs_compat"]`, `keep_vars: true`
  (so dashboard-configured plaintext vars survive `wrangler deploy`), `assets.directory`
  and the `ASSETS` binding.
- Environment bindings configured in Cloudflare or local `.dev.vars`:
  - `SUPABASE_URL` (public configuration value)
  - `SUPABASE_PUBLISHABLE_KEY` (publishable/browser-safe key)
  - `SUPABASE_SERVICE_ROLE_KEY` (server-only secret)
  - `CENTRALONE_API_KEY` (server-only secret)
  - `CENTRALONE_MARGIN_PERCENT` (optional numeric string, default `3.0`)
  - `BINANCE_API_KEY` / `BINANCE_API_SECRET` (server-only secrets for deposit verification)
  - `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (optional shared cache and rate-limit)
  - `ALLOWED_ORIGINS` (optional comma-separated extra allowed origins)
- `SUPABASE_SERVICE_ROLE_KEY`, `BINANCE_API_SECRET`, `CENTRALONE_API_KEY` and
  `UPSTASH_REDIS_REST_TOKEN` MUST NOT be exposed to the browser or returned by any endpoint.

## Authentication and authorization

- `/api/public-config`, `/api/exchange-rates`, `/api/site-theme` and `/api/mercadopago-config`
  are public and unauthenticated.
- `/api/central-one` and `/api/centralone-catalog` require the server-side
  `CENTRALONE_API_KEY`; callers never provide or receive that key or `reseller_price`.
- `/api/create-payment` and `/api/verify-binance-deposit` require a valid Supabase JWT,
  valid same-origin or allowlisted `Origin` header, and apply per-user rate limiting.
- `/api/admin-ops`, `/api/admin-theme`, `/api/admin-mercadopago` and `/api/admin-gems` require
  an authenticated `admin` or `owner` role.
- `/api/redeem-gems` requires a valid Supabase JWT, valid `Origin`, per-user rate limiting and
  an atomic/idempotent RPC deduction from `gem_transactions`.
- `/api/mercadopago-receipt` requires a valid Supabase JWT; `GET` issues temporary signed URLs
  only for the receipt owner or an `admin`/`owner`, and `POST` uploads validated raster receipts
  into the private `payment-receipts` bucket without auto-approving payments.
- `/api/admin-catalog` requires an authenticated `owner` role.
- The browser is never an authorization boundary for financial operations.

## Input and output schemas

| Method | Path | Input | Success output | Failure behavior |
|--------|------|-------|----------------|------------------|
| GET | `/api/public-config` | none | `200` `{ url: string, key: string }`, `Cache-Control: no-store` | `503` `{ error: string }` if env missing |
| GET | `/api/exchange-rates` | none | `200` or `502` `{ source: "Binance P2P", tradeType: "SELL", updatedAt: ISO-8601, rates: { ARS, VES, COP } }`, `Cache-Control: public, max-age=60, s-maxage=60` | `502` when no rate is available |
| GET | `/api/central-one` | none | `200` normalized coverage JSON, `Cache-Control: public, max-age=60` | `503` missing key; `502` upstream/network error |
| GET | `/api/centralone-catalog` | none | `200` public catalog JSON (without `reseller_price`), `Cache-Control: public, max-age=60` | `503` missing key; `502` upstream/network error |
| POST | `/api/create-payment` | JWT + `{ idempotencyKey, items }` | `200` atomic wallet purchase result | `401`/`403`/`409`/`429`/`503` |
| POST | `/api/verify-binance-deposit` | JWT + `{ depositCode }` | `200` verification/approval result | `401`/`403`/`429`/`503` |
| GET | `/api/site-theme` | none | `200` public site theme & background JSON, `Cache-Control: public, max-age=60, s-maxage=60` (returns defaults with `no-store` when unconfigured or table missing) | `405` non-GET; `502` unexpected upstream error |
| GET | `/api/mercadopago-config` | none | `200` public Mercado Pago CVU/Alias/Titular JSON, `Cache-Control: public, max-age=60, s-maxage=60` | `405` non-GET; `502` unexpected upstream error |
| GET/POST | `/api/admin-ops` | JWT (`admin`/`owner`) | `200` dashboard metrics/actions | `401`/`403`/`429`/`503` |
| GET/POST | `/api/admin-theme` | JWT (`admin`/`owner`), JSON (`save_theme`/`reset_theme`) or `multipart/form-data` image upload (`<= 5 MB`) | `200` saved theme config or uploaded Storage public URL | `400`/`401`/`403`/`413`/`429`/`502`/`503` |
| GET/POST | `/api/admin-mercadopago` | JWT (`admin`/`owner`), JSON (`save_mercadopago`) | `200` saved Mercado Pago CVU/Alias/Titular | `400`/`401`/`403`/`429`/`502`/`503` |
| GET/POST | `/api/admin-gems` | JWT (`admin`/`owner`), JSON (`save_global_rate` \| `save_sku_rule` \| `delete_sku_rule`) | `200` gem settings, rules and catalog SKUs | `400`/`401`/`403`/`429`/`502`/`503` |
| POST | `/api/redeem-gems` | JWT + `{ idempotencyKey, items }` | `200` atomic Luxz Gemas redemption result (`bonus_gems = 0`) | `400`/`401`/`403`/`409`/`429`/`502`/`503` |
| GET/POST | `/api/mercadopago-receipt` | JWT; `GET ?path=...` signed URL or `POST multipart/form-data` (`mode=deposit\|order`, `file <= 5 MB`) | `200` temporary signed URL or attached deposit/pending order result | `400`/`401`/`403`/`409`/`413`/`429`/`502`/`503` |
| GET/POST | `/api/admin-catalog` | JWT (`owner`) | `200` custom games/SKUs management | `401`/`403`/`503` |
| any | `/api/*` unknown | none | — | `404` `{ error: "Ruta no encontrada" }`, `Cache-Control: no-store` |

Non-`/api/*` requests that do not match a static asset are delegated to `env.ASSETS.fetch(request)`.

## Runtime notes for Cloudflare Workers

- `node:crypto` is used synchronously for Binance Pay HMAC-SHA256 signing and requires
  `nodejs_compat` in `wrangler.jsonc`.
- Server adapters pass the Worker `env` explicitly into `createRedisClientFromEnv(env)` instead
  of relying on `process.env`.
- Rate limiting reads `cf-connecting-ip` before proxy fallback headers.
- Origin validation supports `x-forwarded-proto`, Cloudflare `cf-visitor` and `host`.

## Migration and rollback

- Migration (1.2.0): added `/api/verify-binance-deposit`, `/api/admin-ops`, `/api/admin-catalog`,
  enabled `nodejs_compat`, passed `env` explicitly to Redis/cache clients, added `cf-connecting-ip`
  rate-limit key extraction and `cf-visitor` origin protocol parsing.
- Migration (1.3.0): added public `GET /api/site-theme` and authenticated `GET/POST /api/admin-theme`
  for admin/owner-managed default theme, background color/image (via Supabase Storage bucket
  `site-backgrounds`), overlay opacity and snow toggle.
- Migration (1.4.0): added public `GET /api/mercadopago-config`, authenticated
  `GET/POST /api/admin-mercadopago` and `GET/POST /api/mercadopago-receipt` (private Storage
  bucket `payment-receipts`, 5-minute signed URLs, mandatory receipt for Mercado Pago deposits
  and pending checkout orders).
- Migration (1.5.0): removed hardcoded `+ bono` labels, added `GET/POST /api/admin-gems` and
  `POST /api/redeem-gems` (global `gems_per_usdt` rate + per-SKU bonus and override rules,
  atomic credit on `completado`, reversal on `reembolsado`, and no-loop gem redemption).
- Rollback: revert Worker/adapter/config changes. SQL migrations remain incremental and untouched.
