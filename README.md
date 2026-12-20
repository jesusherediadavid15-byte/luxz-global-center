LUXZ GLOBAL CENTER — ACTUALIZACIÓN DE CATÁLOGO + CUENTAS + MONEDERO

ESTA ENTREGA PARTE DEL ZIP MÁS RECIENTE DE LGC Y CONSERVA:
- Catálogo de seis juegos, logos, navegación por juego, buscador y precios existentes.
- Selector de Argentina, Venezuela y Colombia.
- Cuentas Supabase: registro, inicio/cierre de sesión, perfil y ajustes.
- Consulta de pedidos, avisos y Luxz Gemas.
- Funciones public-config.js y exchange-rates.js.

NUEVO EN ESTA ACTUALIZACIÓN:
- Pestaña Mi saldo dentro de Mi cuenta.
- Monedero expresado en USDT.
- Solicitudes de depósito desde 0.10 USDT.
- Código único por solicitud con formato LXZ-XXXXXXXXXX y vencimiento de 30 minutos.
- Métodos permitidos: Argentina Binance y Mercado Pago; Venezuela Binance; Colombia Binance.
- Historial de solicitudes y movimientos de saldo.
- El depósito queda PENDIENTE; la web no acredita saldo por capturas o referencias.
- Sin bonos por depósitos.

INSTALACIÓN EN GITHUB / NETLIFY:
1. Haz una copia de seguridad del repositorio actual.
2. Reemplaza el CONTENIDO de public/ por el contenido de public/ de este ZIP.
3. Como ya ejecutaste WALLET_MIGRATION.sql anteriormente, NO lo vuelvas a ejecutar. Ejecuta solamente el nuevo archivo WALLET_CODES_MIGRATION.sql UNA SOLA VEZ en Supabase > SQL Editor. Esta migración agrega los códigos a la tabla existente. NO ejecutes SUPABASE_SCHEMA.sql ni repitas migraciones anteriores.
4. No reemplaces ni borres netlify.toml ni otras funciones que ya estén en el repositorio.
5. Conserva create-payment.js y cualquier otra función existente. Si public-config.js y exchange-rates.js ya existen, compara y actualiza solo esos dos archivos con los de este ZIP.
6. Haz commit y espera el deploy de Netlify.

PENDIENTE ANTES DE RECIBIR DINERO REAL:
- Configurar y probar la integración oficial de Binance. El ID de Binance Pay mostrado es 1263548233; por sí solo no confirma pagos ni permite leer automáticamente las notas.
- Configurar alias/datos de Mercado Pago y el procedimiento para enviar comprobante (incluido el WhatsApp de soporte).
- Crear un proceso administrativo/backend seguro para verificar cada depósito y aprobarlo. Solo entonces se inserta el movimiento positivo en wallet_transactions.
- Conectar el uso del saldo al checkout mediante una operación segura del servidor que valide saldo y descuente el importe de forma atómica.
- No se habilita todavía pago con saldo en compras, pago automático Binance ni carga de imagen de comprobante desde esta versión.

SEGURIDAD:
- El navegador puede crear una solicitud pendiente y consultar solo sus propios depósitos/movimientos.
- El navegador NO puede aprobar depósitos, insertar movimientos de saldo ni cambiar el saldo.
- No publiques SUPABASE_SERVICE_ROLE_KEY. No la pongas en Netlify como variable accesible al navegador ni en GitHub.
- Nunca acredites dinero basándote únicamente en una captura: verifica el ingreso real.

IMPORTANTE: Esta actualización integra la interfaz y la base segura de solicitudes del monedero, pero no significa que Binance/Mercado Pago estén cobrando automáticamente ni que el monedero ya pueda gastarse. Los datos de pago y el proceso de aprobación/uso seguro son el último tramo de integración.


CAMBIOS VISUALES DE ESTA VERSIÓN:
- Free Fire organizado en Diamantes, Tarjetas y Paquetes de nivel, con aviso de requisito del pase de nivel.
- Roblox muestra aviso de categoría +18/U18 y solicita usuario exacto al preparar el pedido.
- PUBG Mobile separado en UC y Prime.
- Pase Booyah aparece como próximamente porque no hay precio confirmado; no permite compra hasta configurarlo.
- Tema Navidad Nevada y aviso de marcas al pie de página.

ESTADO REAL DE PAGOS Y CORREO:
- El registro de cuentas usa confirmación de correo de Supabase.
- La aprobación administrativa de depósitos por correo NO está implementada en este ZIP.
- Binance Pay real/automático NO está integrado ni verificado. El ID 1263548233 por sí solo no habilita cobros automáticos; hace falta la integración oficial, credenciales Merchant/API y verificación backend/webhook. No se ha confirmado que una cuenta personal permita leer la nota del pago mediante API.
- Este ZIP conserva solicitudes pendientes de depósito; no acredita dinero ni procesa compras automáticamente.
- No habilites pagos reales hasta completar esas integraciones y probarlas.

NUEVA INTERFAZ DE CÓDIGOS LXZ:
- La página llama a la función SQL create_wallet_deposit_with_code para crear la solicitud y generar el código desde la base de datos.
- El navegador no elige ni puede modificar el código. La función valida sesión, país, método y monto.
- Los códigos vencen a los 30 minutos. La expiración todavía no cancela ni marca automáticamente una solicitud como vencida.
- El código sirve para identificar el pago; no es prueba de pago y no acredita saldo. La verificación automática depende de una integración Binance oficial que pueda asociar el código con una transacción confirmada.
- Para actualizar el sitio, reemplaza los archivos dentro de public/ por los de este ZIP y conserva las funciones Netlify que ya están en tu repositorio, especialmente create-payment.js. Sube también WALLET_CODES_MIGRATION.sql para ejecutarlo manualmente en Supabase; no subas el SQL a Netlify ni lo ejecutes desde el navegador.

## Validación automática

GitHub Actions ejecuta la batería de CI en cada `push`, pull request y también manualmente:

- Pruebas unitarias con Vitest.
- Comprobación TypeScript y build de producción de Vite y Netlify Functions.
- Auditoría de dependencias con umbral alto.
- Smoke tests HTTP de la página, estilos, módulos TypeScript y recursos estáticos.

La CI no requiere secretos de producción ni modifica datos de Supabase. Netlify puede seguir
desplegando mediante su integración Git; este workflow valida el cambio, pero no sustituye la
configuración de despliegue de Netlify.
