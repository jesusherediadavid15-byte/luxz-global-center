# Especificación de cantidades y compra directa

**Feature:** Feature-003
**Estado:** Aprobada
**Versión:** 1.0.0
**Alcance:** Catálogo público, tarjetas de productos, carrito y checkout

## Objetivo

Permitir seleccionar unidades por producto y iniciar la compra directa desde el catálogo,
manteniendo intactos los métodos de pago, validaciones, persistencia de cuenta y límites
existentes del servidor.

## Requisitos funcionales

### RF-01 Selector de cantidad

- Cada producto disponible muestra controles `−`, cantidad y `+`.
- La cantidad inicial es 1.
- La cantidad mínima es 1 y la máxima visible es 5.
- Los controles deshabilitados no permiten superar los límites.

### RF-02 Subtotal automático

- El precio mostrado junto a la cantidad se actualiza según `precio unitario × cantidad`.
- El subtotal usa la moneda visible seleccionada por el país.
- El subtotal se recalcula sin recargar la página.

### RF-03 Agregar al carrito

- “Enviar al carrito” incorpora la cantidad seleccionada.
- Si el producto ya existe en el carrito, se conserva una sola línea y se suma la cantidad.
- El total del carrito usa la cantidad de cada línea.

### RF-04 Comprar directo

- “Comprar” inicia el flujo de checkout con el producto seleccionado y su cantidad.
- No requiere pulsar primero “Enviar al carrito”.
- Conserva el flujo existente de autenticación, datos del jugador y métodos de pago.

### RF-05 Persistencia y pagos

- La cantidad se guarda en el carrito del usuario autenticado.
- Antes de enviar al servidor, la cantidad se expande a líneas de compra individuales,
  respetando el límite actual de 20 líneas.
- No se cambia Supabase, Cloudflare, Binance, Mercado Pago ni contratos financieros.

## Criterios de aceptación

| ID | Condición | Resultado esperado |
|---|---|---|
| AC-01 | Usuario abre un producto | La cantidad visible comienza en 1 |
| AC-02 | Usuario pulsa `+` cuatro veces | La cantidad visible llega a 5 |
| AC-03 | Usuario pulsa `−` con cantidad 1 | La cantidad permanece en 1 |
| AC-04 | Usuario cambia cantidad | El subtotal cambia inmediatamente |
| AC-05 | Usuario agrega 3 unidades | El carrito conserva 3 unidades y calcula el total ×3 |
| AC-06 | Usuario pulsa Comprar | Se abre el checkout con la cantidad elegida |
| AC-07 | Usuario cambia país | Se recalcula el subtotal en la moneda visible |
| AC-08 | Usuario envía una compra | El servidor recibe líneas individuales y valida precios |

## Fuera de alcance

- Cambios de API o contratos de pago.
- Migraciones de base de datos.
- Nuevos proveedores o métodos de pago.
- Cantidades superiores a 5 desde la interfaz.

## Riesgos e impacto

- El carrito almacenado anteriormente no contiene cantidad; se interpreta como 1.
- La cantidad debe limitarse para conservar el máximo actual de líneas del servidor.
- Los totales manuales deben seguir usando precios y datos validados por el servidor.
