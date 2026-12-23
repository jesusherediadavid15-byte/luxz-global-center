# LUXZ GLOBAL CENTER

Aplicación web de recargas digitales (Free Fire, Roblox, Blood Strike, PUBG Mobile, Mobile Legends y Delta Force) con frontend en TypeScript/Vite, funciones serverless en Netlify Functions y base de datos/autenticación en Supabase.

## Funcionalidades actuales

- **Catálogo en vivo (Central One):**
  - Sincronización automática desde `/.netlify/functions/centralone-catalog` (caché TTL en servidor de 120 s, solo los 102 SKUs de la tienda, sin exponer `reseller_price` ni `marginPercent`).
  - Margen configurable con `CENTRALONE_MARGIN_PERCENT` (por defecto `3.0%`, redondeo hacia arriba a 2 decimales).
  - Detección de productos `Sin stock` en tiempo real y actualización de precios en el carrito.
  - Cobertura de validación de jugadores en `/.netlify/functions/central-one` (caché TTL de 5 min).
- **Cotizaciones en vivo (`/.netlify/functions/exchange-rates`):**
  - Tasas públicas de Binance P2P para **`ARS`**, **`VES`** y **`COP`** (caché TTL de 60 s, respaldo local `1 USDT = 1.740 ARS` si falla).
- **Cuentas y monedero (Supabase):**
  - Registro, inicio/cierre de sesión con `onAuthStateChange`, perfil, pedidos, avisos (con badge de no leídos y botón *Marcar leídos*), Luxz Gemas y misiones.
  - **Depósitos Binance Pay:** código único `LXZ-XXXXXXXXXX` (30 min), botón *Copiar código*, cuenta regresiva, tarjeta con ID `1263548233` y slot para QR (`/images/binance-pay-qr.png`), polling automático (se pausa si la pestaña está oculta) y verificación/acreditación atómica e idempotente en servidor (`/.netlify/functions/verify-binance-deposit`) con notificación automática en **Avisos**.
  - **Compras con Saldo LGC (USDT):** `POST /.netlify/functions/create-payment` valida JWT, origen (`Origin`), precios/stock en servidor y datos de jugador, e invoca la RPC atómica e idempotente `purchase_with_wallet`.
  - **Mercado Pago:** las solicitudes quedan pendientes para aprobación manual desde el panel Admin.
- **Dashboard Admin (protegido por rol `admin`/`owner`):**
  - Invisible para usuarios normales.
  - Muestra métricas de ventas verificadas/completadas, reembolsos, depósitos pendientes, usuarios y saldos en monederos.
  - Permite aprobar/rechazar depósitos y avanzar pedidos (`en_proceso`, `completado`, `reembolsado` atómico e idempotente) con registro en `admin_audit_logs`.
  - **Gestión de juegos (solo `owner`):** permite crear/pausar juegos personalizados, buscar SKUs activos en Central One (`/.netlify/functions/admin-catalog`) y agregar/eliminar paquetes sin tocar código ni redesplegar.
- **Caché de dos niveles y rate-limiting (Upstash Redis opcional):**
  - `centralone-catalog` (120 s), `central-one` (300 s) y `exchange-rates` (60 s) usan caché L1 en memoria y L2 compartida en **Upstash Redis REST** si `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` están configuradas.
  - `verify-binance-deposit` (10 req/min), `create-payment` (8 req/min) y `admin-ops` POST (30 req/min) aplican límite de frecuencia por usuario (Redis distribuido o respaldo en memoria) devolviendo `429` + `Retry-After`.
  - Si Redis no está configurado o falla, todo sigue funcionando automáticamente con degradación limpia (Supabase sigue siendo la única fuente de verdad financiera).
- **UX/UI y calidad:**
  - Barra superior equilibrada en 3 zonas con botón de modo oscuro/claro (`localStorage` + sin parpadeo FOUC).
  - **Carrito autenticado:** el botón **Carrito** solo se muestra con sesión iniciada; al pulsar **Enviar al carrito** sin sesión, se abre **Mi cuenta** y el producto se agrega automáticamente al iniciar sesión. Incluye persistencia por usuario (`localStorage`), botón **Quitar** por producto y **Vaciar carrito**.
  - TypeScript en modo **`strict: true`** tanto en `tsconfig.public.json` como en `tsconfig.functions.json`.
  - Escape HTML compartido (`escapeHtml`) y validación de `Origin` en endpoints de mutación.

## Arquitectura modular

El proyecto separa adaptadores HTTP, lógica de servidor, persistencia y UI en módulos pequeños y cohesivos:

- **`netlify/functions/`** (8 adaptadores delgados): `admin-catalog`, `admin-ops`, `central-one`, `centralone-catalog`, `create-payment`, `exchange-rates`, `public-config`, `verify-binance-deposit`.
- **`src/server/`** (22 módulos): servicios de negocio (`*-service.ts`), repositorios de Supabase (`supabase-wallet-repo.ts`, `supabase-admin-repo.ts`, `supabase-catalog-repo.ts`, `supabase-http.ts`), caché TTL + Redis (`ttl-cache.ts`, `redis-client.ts`, `shared-cache.ts`), rate-limit (`rate-limiter.ts`), métricas admin (`admin-metrics.ts`) y guardrails (`origin-guard.ts`, `player-validation.ts`, `quote-price.ts`, `centralone-store-map.ts`).
- **`public/`**: `index.html`, `styles.css` y módulos TypeScript estrictos para catálogo, carrito/checkout, cuenta, monedero/depósitos Binance, tema claro/oscuro, notificaciones y vista de Dashboard Admin + gestor de juegos `owner`.
- **`tests/`**: 21 suites de pruebas unitarias con Vitest (`npm test`).

## Variables de entorno

Configúralas en `.env` (local, ignorado por Git) y en **Netlify → Site configuration → Environment variables** (luego ejecuta **Trigger deploy → Clear cache and deploy site** para que apliquen):

| Variable | Uso | ¿Secreta? |
|---|---|---|
| `SUPABASE_URL` | URL del proyecto Supabase | No |
| `SUPABASE_PUBLISHABLE_KEY` | Clave pública (`anon` / `sb_publishable_...`) | No |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave secreta de servidor (`service_role` / `sb_secret_...`) | **Sí (solo servidor)** |
| `BINANCE_API_KEY` | API Key de Binance (solo lectura) | **Sí** |
| `BINANCE_API_SECRET` | API Secret de Binance | **Sí** |
| `CENTRALONE_API_KEY` | API Key de Central One | **Sí** |
| `CENTRALONE_MARGIN_PERCENT` | Margen sobre costo (opcional, defecto `3.0`) | No |
| `ALLOWED_ORIGINS` | Orígenes extra permitidos separados por coma (opcional) | No |
| `UPSTASH_REDIS_REST_URL` | URL REST de Upstash Redis para caché compartida y rate-limit (opcional) | No |
| `UPSTASH_REDIS_REST_TOKEN` | Token REST de Upstash Redis (opcional, solo servidor) | **Sí** |

> **QR real de Binance Pay (opcional):** guarda tu imagen QR real en `static/images/binance-pay-qr.png`. Mientras no exista, la interfaz muestra el ID `1263548233` para copiar sin romper el diseño.

## Migraciones SQL en Supabase (en orden, una sola vez)

Netlify no ejecuta migraciones automáticamente. Córrelas en **Supabase → SQL Editor**:

1. `SUPABASE_SCHEMA.sql`
2. `WALLET_MIGRATION.sql`
3. `WALLET_CODES_MIGRATION.sql`
4. `WALLET_BINANCE_VERIFICATION_MIGRATION.sql`
5. `WALLET_PURCHASE_MIGRATION.sql`
6. `ADMIN_OPERATIONS_MIGRATION.sql`
7. `ADMIN_DASHBOARD_METRICS_MIGRATION.sql` *(opcional: mejora rendimiento; sin ella usa fallback REST)*
8. `CATALOG_MANAGEMENT_MIGRATION.sql` *(habilita juegos y SKUs personalizados desde el panel `owner`)*

Para otorgarte rol `owner` una vez en Supabase SQL Editor:

```sql
insert into public.admin_users (user_id, role)
select id, 'owner' from auth.users where email = 'tu@correo.com'
on conflict (user_id) do nothing;
```

## Desarrollo local y validación

- **Requisito:** Node.js **`>= 22.12.0`** (requerido por `vitest`, `vite` y `@supabase/supabase-js`; GitHub Actions CI usa `22.18.0` y `netlify.toml` fija `NODE_VERSION = "22"`).
- Ejecuta siempre los comandos desde la carpeta **`luxz-global-center`** (no desde la carpeta padre `new/`, ya que `netlify dev` fuera del proyecto genera una carpeta `.netlify` suelta y devuelve 404).

```powershell
cd luxz-global-center
npm ci
npx netlify-cli dev   # levanta frontend + funciones en http://localhost:8888
```

Scripts de verificación locales:

```powershell
npm test             # pruebas unitarias (Vitest)
npm run check        # tsc --noEmit (strict: true en público y funciones) + vite build
npm run smoke        # smoke tests HTTP locales
npm run sync:memory  # sincroniza MEMORY.md desde AGENTS.md
```

Flujo de validación en GitHub Actions (`.github/workflows/ci.yml`, Node `22.18.0`):

1. `npm ci`
2. `npm test`
3. `npm run check`
4. `npm audit --audit-level=high`
5. `npm run smoke`

## Pendiente / seguridad antes de automatizar entregas

- Los pedidos pagados con **Saldo LGC** quedan en `pago_verificado` y la entrega de recargas todavía se realiza manualmente (no se dispara aún el endpoint de compra automática en Central One).
- **Mercado Pago** requiere revisión y aprobación manual desde la pestaña **Admin**.
- Nunca subas `.env`, claves `service_role` ni credenciales privadas a GitHub ni a archivos dentro de `public/`.
