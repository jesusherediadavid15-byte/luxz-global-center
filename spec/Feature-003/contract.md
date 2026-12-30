# Feature-003 Quantity and Direct Purchase Contract

**Status**: Approved | **Version**: 1.0.0

**Producer**: Interfaz pública del catálogo y carrito

**Consumer**: Navegadores de escritorio y móviles

## Purpose

Define la interacción local de cantidad y compra directa sin modificar contratos de pago,
proveedores, bases de datos ni autorización del servidor.

## Preconditions

- JavaScript disponible.
- El producto está disponible y tiene stock.
- El usuario está autenticado para abrir el checkout o se solicita inicio de sesión.

## Input

```text
- Selección de cantidad: entero entre 1 y 5
- Acción “Enviar al carrito”
- Acción “Comprar”
- País seleccionado
```

## Output

```text
- Controles de cantidad accesibles
- Subtotal unitario × cantidad
- Línea de carrito con cantidad
- Total del carrito multiplicado por cantidades
- Checkout con la selección directa
```

## State transitions

| From | Event | To | Guard |
|---|---|---|---|
| Cantidad 1 | Pulsa `−` | Cantidad 1 | Nunca baja de 1 |
| Cantidad n | Pulsa `+` | n + 1 | n < 5 |
| Producto seleccionado | Cambia cantidad | Subtotal recalculado | Cantidad válida |
| Producto disponible | Agregar | Línea de carrito con cantidad | Usuario autenticado |
| Producto disponible | Comprar | Checkout directo | Usuario autenticado o login |
| Checkout | Enviar pago | Líneas individuales | Máximo 20 líneas |

## Failure behavior

| Condition | Stable error | HTTP or result status | Retry |
|---|---|---|---|
| Cantidad fuera de rango | Se normaliza a 1..5 | Sin mutación | Sí |
| Usuario sin sesión | Solicita inicio de sesión | Sin mutación de pago | Sí |
| Producto sin stock | Controles deshabilitados | Sin mutación | Sí |
| Cantidad expandida >20 líneas | Indica reducir selección | Sin mutación | Sí |

## Security and integrity

- Los precios siguen siendo validados y calculados por el servidor.
- El navegador solo prepara líneas visibles y no cambia balances.
- El servidor conserva autenticación, idempotencia y validación de SKU.

## Acceptance examples

- GIVEN una tarjeta disponible, WHEN cambia cantidad, THEN el subtotal visible cambia.
- GIVEN cantidad 3, WHEN agrega al carrito, THEN la línea conserva 3 unidades.
- GIVEN cantidad 2, WHEN pulsa Comprar, THEN el checkout recibe 2 unidades.
- GIVEN carrito con cantidad, WHEN paga, THEN se envían líneas individuales válidas.

## Migration and rollback

- Migration: añadir campos locales opcionales de cantidad; datos antiguos usan 1.
- Rollback: revertir interfaz y persistencia local; no requiere migración de datos.
