# Contrato: margen local de precios

- Versión: 1.0.0
- Productor: módulo frontend compartido de precios locales
- Consumidores: catálogo, carrito y checkout

## Configuración

El margen local se define una única vez en `public/local-pricing.ts`.

## Entrada

- Importe base local finito y mayor o igual que cero.
- Moneda: `ARS`, `VES` o `COP`.
- Margen local opcional solo para pruebas/configuración interna.

## Resultado

- Importe local con el margen aplicado una sola vez.
- ARS y COP: redondeados hacia arriba a unidad.
- VES: redondeado hacia arriba a centavo.
- El precio USDT de entrada no se modifica.

## Comportamiento

- El margen local no debe acumularse.
- Catálogo, carrito y checkout deben llamar al mismo módulo.
- El margen comercial USDT de Central One permanece independiente.
- Una consulta fallida no reemplaza una cotización válida previa.
- La interfaz pública no muestra estados de consulta ni valores técnicos de tasa.

## Ejemplos

- Base local `1000`, margen `2 %`, ARS => `1020`.
- Base local `1000.004`, margen `2 %`, VES => `1020.01`.
- Base local `1000.4`, margen `2 %`, COP => `1021`.
