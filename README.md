# LUXZ GLOBAL CENTER

Aplicación web de recargas digitales (Free Fire, Roblox, Blood Strike, PUBG Mobile, Mobile Legends y Delta Force) con frontend en TypeScript/Vite, backend en **Cloudflare Workers (Static Assets)** y base de datos/autenticación en **Supabase**.

## Funcionalidades actuales

- **Catálogo en vivo (Central One):**
  - Sincronización automática desde `/api/centralone-catalog` (caché TTL en servidor de 120 s, solo los SKUs habilitados de la tienda, sin exponer `reseller_price` ni `marginPercent`).
  - Margen configurable con `CENTRALONE_MARGIN_PERCENT` (por defecto `3.0%`, redondeo hacia arriba a 2 decimales).
  - Detección de productos `Sin stock` en tiempo real y actualización de precios en el carrito.
  - Cobertura de validación de jugadores en `/api/central-one` (caché TTL de 5 min).
- **Cotizaciones en vivo (`/api/exchange-rates`):**
  - Tasas públicas de Binance P2P para **`ARS`**, **`VES`** y **`COP`** (caché TTL de 60 s, respaldo local `1 USDT = 1.740 ARS` si falla).
  - Margen local de protección del 2 % centralizado en `public/local-pricing.ts`, aplicado una sola vez y redondeado hacia arriba en catálogo, carrito y checkout sin modificar los precios USDT.
- **Cuentas y monedero (Supabase):**
  - Registro, inicio/cierre de sesión con `onAuthStateChange`, perfil, pedidos, avisos (con badge de no leídos y botón *Marcar leídos*), Luxz Gemas y misiones.
  - **Depósitos Binance Pay:** código único `LXZ-XXXXXXXXXX` (30 min), botón *Copiar código*, cuenta regresiva, tarjeta con ID `1263548233` y slot para QR (`/images/binance-pay-qr.png`), polling automático (se pausa si la pestaña está oculta) y verificación/acreditación atómica e idempotente en servidor (`/api/verify-binance-deposit`) con notificación automática en **Avisos**.
  - **Compras con Saldo LGC (USDT):** `POST /api/create-payment` valida JWT, origen (`Origin`), precios/stock en servidor y datos de jugador, e invoca la RPC atómica e idempotente `purchase_with_wallet`.
  - **Mercado Pago (CVU/Alias administrable + comprobante obligatorio):** el admin/owner configura CVU, Alias, Titular y nota desde **Admin**. Al elegir Mercado Pago (tanto en **Mi saldo** como en el **Carrito**), el comprador ve los datos para transferir y debe subir la captura (JPEG/PNG/WebP/AVIF, máx. 5 MB), guardada en el bucket privado `payment-receipts` de Supabase Storage. Los admins/owners la revisan con enlace firmado temporal de 5 minutos y aprueban/rechazan manualmente.
- **Dashboard Admin (protegido por rol `admin`/`owner`):**
  - Invisible para usuarios normales.
  - Métricas de ventas verificadas/completadas, reembolsos, depósitos pendientes, usuarios y saldos en monederos.
  - Permite aprobar/rechazar depósitos y avanzar pedidos (`en_proceso`, `completado`, `reembolsado` atómico e idempotente) con registro en `admin_audit_logs`.
  - **Apariencia y fondo del sitio (`admin`/`owner`):** permite elegir el tema por defecto (`oscuro`/`claro`), un color sólido o subir una imagen de fondo (JPEG, PNG, WebP o AVIF, máx. 5 MB) a Supabase Storage (`site-backgrounds`), ajustar el oscurecimiento y la nieve decorativa (`/api/admin-theme` y `/api/site-theme`). Los visitantes aún pueden alternar entre modo claro y oscuro desde el botón `☀️/🌙`.
  - **Bonos y canjes (Luxz Gemas, `admin`/`owner`):** el panel **Admin** permite asignar bonos de Luxz Gemas por SKU (reemplazando el texto fijo `+ bono` por `+ XX Luxz Gemas` únicamente cuando existe bono asignado) y configurar el canje en modo híbrido (tasa global `gems_per_usdt` + costo manual o desactivación por SKU). Las gemas de bono se acreditan al marcar el pedido como `completado`, se revierten si se reembolsa, y los canjes se realizan atómicamente desde el carrito con `bonus_gems = 0`.
  - **Gestión de juegos (solo `owner`):** permite crear/pausar juegos personalizados, buscar SKUs activos en Central One (`/api/admin-catalog`) y agregar/eliminar paquetes sin tocar código ni redesplegar.
- **Caché de dos niveles y rate-limiting (Upstash Redis opcional):**
  - `centralone-catalog` (120 s), `central-one` (300 s) y `exchange-rates` (60 s) usan caché L1 en memoria y L2 compartida en **Upstash Redis REST** si `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` están configuradas.
  - `verify-binance-deposit` (10 req/min), `create-payment` (8 req/min) y `admin-ops` POST (30 req/min) aplican límite de frecuencia por usuario (`429` + `Retry-After`).
- **UX/UI y calidad:**
  - Barra superior equilibrada con botón de modo oscuro/claro (`localStorage`).
  - **Catálogo con cantidad:** selector `− / +` por producto (1 a 5 unidades), subtotal automático y acciones separadas **Enviar al carrito** y **Comprar**.
  - **Carrito autenticado:** persistencia por usuario (`localStorage`), botón **Quitar** y **Vaciar carrito**.
  - Escape HTML compartido (`escapeHtml`) y validación de `Origin` en endpoints de mutación.

## Arquitectura

| Componente            | Ubicación               | Responsabilidad                                                                        |
| --------------------- | ------------------------ | -------------------------------------------------------------------------------------- |
| Frontend              | `public/`, `static/` | Interfaz, catálogo, cuenta, monedero y panel admin; build Vite en `dist/`           |
| Worker                | `worker/index.ts`      | Enrutamiento `/api/*` y entrega de assets estáticos (`ASSETS`)                    |
| Servicios de servidor | `src/server/`          | Adaptadores delgados, servicios de negocio, repositorios Supabase, caché y rate-limit |
| Base de datos         | Supabase/PostgreSQL      | Auth, RLS, pedidos, monedero, auditoría y gemas                                       |
| Configuración        | `wrangler.jsonc`       | Worker (`nodejs_compat`), assets `./dist` y binding `ASSETS`                     |

### Endpoints del Worker




| Método  | Ruta                            | Descripción                                                              |
| -------- | ------------------------------- | ------------------------------------------------------------------------- |
| GET      | `/api/public-config`          | Devuelve `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` (nunca secretos) |
| GET      | `/api/site-theme`             | Configuración pública de tema por defecto y fondo del sitio           |
| GET      | `/api/mercadopago-config`     | Datos públicos de Mercado Pago (CVU, Alias, Titular)                  |
| GET      | `/api/exchange-rates`         | Cotizaciones públicas Binance P2P para `ARS`, `VES` y `COP`        |
| GET      | `/api/central-one`            | Consulta cobertura de Central One (requiere `CENTRALONE_API_KEY`)       |
| GET      | `/api/centralone-catalog`     | Catálogo público de Central One con margen y catálogo dinámico        |
| POST     | `/api/create-payment`         | Compra atómica con Saldo LGC (requiere JWT y `Origin` válido)         |
| POST     | `/api/redeem-gems`            | Canje atómico con Luxz Gemas (`bonus_gems = 0`)                       |
| POST     | `/api/verify-binance-deposit` | Verifica y acredita depósitos Binance Pay (atómico e idempotente)       |
| GET/POST | `/api/admin-ops`              | Dashboard y operaciones administrativas (`admin`/`owner`)             |
| GET/POST | `/api/admin-theme`            | Tema por defecto, color/imagen de fondo (Storage) y nieve (`admin`/`owner`) |
| GET/POST | `/api/admin-mercadopago`      | Configuración de CVU/Alias/Titular de Mercado Pago (`admin`/`owner`)        |
| GET/POST | `/api/admin-gems`             | Bonos por SKU y tasa/canjes de Luxz Gemas (`admin`/`owner`)                 |
| GET/POST | `/api/mercadopago-receipt`    | Subida privada de comprobantes y enlaces firmados temporales                |
| GET/POST | `/api/admin-catalog`          | Gestión de juegos/SKUs personalizados (`owner`)                        |

Las rutas desconocidas dentro de `/api/*` responden `404` JSON. El resto se delega al binding `ASSETS` (`dist/`).

## Requisitos

- Node.js 22.19 o superior.
- Cuenta de Cloudflare para desplegar.
- Proyecto Supabase con las migraciones aplicadas.

## Instalación y desarrollo local

```powershell
npm ci
Copy-Item .dev.vars.example .dev.vars
```

Completa los valores en `.dev.vars` (ignorado por Git):

| Variable                      | Uso                                                              | ¿Secreta?                    |
| ----------------------------- | ---------------------------------------------------------------- | ----------------------------- |
| `SUPABASE_URL`              | URL pública del proyecto Supabase                               | No                            |
| `SUPABASE_PUBLISHABLE_KEY`  | Clave publicable (`anon` / `sb_publishable_...`)             | No                            |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave secreta de servidor (`service_role` / `sb_secret_...`) | **Sí (solo servidor)** |
| `BINANCE_API_KEY`           | API Key de Binance (solo lectura)                                | **Sí**                 |
| `BINANCE_API_SECRET`        | API Secret de Binance                                            | **Sí**                 |
| `CENTRALONE_API_KEY`        | API Key de Central One                                           | **Sí**                 |
| `CENTRALONE_MARGIN_PERCENT` | Margen sobre costo (opcional, defecto `3.0`)                   | No                            |
| `ALLOWED_ORIGINS`           | Orígenes extra permitidos separados por coma (opcional)         | No                            |
| `UPSTASH_REDIS_REST_URL`    | URL REST de Upstash Redis para caché/rate-limit (opcional)      | No                            |
| `UPSTASH_REDIS_REST_TOKEN`  | Token REST de Upstash Redis (opcional, solo servidor)            | **Sí**                 |

Ejecuta frontend y Worker juntos en local (`http://localhost:8787`):

```powershell
npm run dev:cloudflare
```

### Scripts

| Script                        | Descripción                                                |
| ----------------------------- | ----------------------------------------------------------- |
| `npm run dev`               | Servidor Vite solo para desarrollo de interfaz              |
| `npm run dev:cloudflare`    | Compila el frontend y levanta Worker + assets con Wrangler  |
| `npm run build`             | Valida TypeScript público y genera `dist/` con Vite      |
| `npm run build:worker`      | Valida TypeScript del Worker y de `src/server/`           |
| `npm run check`             | Ejecuta `build` y `build:worker`                        |
| `npm run check:cloudflare`  | Ejecuta `check` y `wrangler deploy --dry-run`           |
| `npm test`                  | Pruebas unitarias con Vitest                                |
| `npm run smoke`             | Smoke tests HTTP del frontend local                         |
| `npm run deploy:cloudflare` | Ejecuta `check` y publica con `wrangler deploy`         |
| `npm run sync:memory`       | Sincroniza el snapshot de `MEMORY.md` desde `AGENTS.md` |

## Despliegue en Cloudflare Workers

```powershell
npx wrangler login
npm run deploy:cloudflare
```

Configura las variables y secretos en **Cloudflare Dashboard → Workers & Pages → luxz-global-center → Settings → Variables and Secrets** (o con `npx wrangler secret put <NOMBRE>`). `wrangler.jsonc` incluye `"keep_vars": true` para que los despliegues automáticos no borren las variables de texto plano configuradas en el dashboard. Actualiza en Supabase Auth (**URL Configuration**) la **Site URL** y las **Redirect URLs** al dominio de Cloudflare.

> **QR real de Binance Pay (opcional):** guarda tu imagen QR real en `static/images/binance-pay-qr.png`.

## Migraciones SQL en Supabase (en orden, una sola vez)

Ejecútalas manualmente en **Supabase → SQL Editor**:

1. `SUPABASE_SCHEMA.sql`
2. `WALLET_MIGRATION.sql`
3. `WALLET_CODES_MIGRATION.sql`
4. `WALLET_BINANCE_VERIFICATION_MIGRATION.sql`
5. `WALLET_PURCHASE_MIGRATION.sql`
6. `ADMIN_OPERATIONS_MIGRATION.sql`
7. `ADMIN_DASHBOARD_METRICS_MIGRATION.sql` *(opcional: mejora rendimiento; sin ella usa fallback REST)*
8. `CATALOG_MANAGEMENT_MIGRATION.sql` *(habilita juegos y SKUs personalizados desde el panel `owner`)*
9. `SITE_THEME_MIGRATION.sql` *(habilita tabla `site_settings` y bucket público `site-backgrounds` para el fondo administrable)*
10. `MERCADO_PAGO_RECEIPTS_MIGRATION.sql` *(habilita tabla `payment_settings`, columnas de comprobante, RPC `create_mercadopago_orders` y bucket privado `payment-receipts`)*
11. `LUXZ_GEMS_SYSTEM_MIGRATION.sql` *(habilita `gem_settings`, `sku_gem_rules`, acreditación/reverso de bonos en `admin_update_order_status` y RPC `redeem_with_gems`)*

Para otorgar rol `owner` una vez:

```sql
insert into public.admin_users (user_id, role)
select id, 'owner' from auth.users where email = 'tu@correo.com'
on conflict (user_id) do nothing;
```

## Validación y CI

GitHub Actions (`.github/workflows/ci.yml`) ejecuta: `npm ci`, `npm test`, `npm run check`, `npm audit --audit-level=high`, `npm run smoke` y `wrangler deploy --dry-run`.

## Pendiente / seguridad antes de automatizar entregas

- Los pedidos pagados con **Saldo LGC** quedan en `pago_verificado` y la entrega de recargas todavía se realiza manualmente.
- **Mercado Pago** requiere revisión y aprobación manual desde la pestaña **Admin**.
- Nunca subas `.dev.vars`, `.env`, claves `service_role` ni credenciales privadas al repositorio ni a `public/`.
