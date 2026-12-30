# Feature-004: Margen local de precios

## Estado

Aprobada para implementación.

## Requisitos

- Mantener los precios USDT públicos sin modificaciones.
- Aplicar un margen local del 2 % sobre los equivalentes locales ARS, VES y COP.
- Aplicar el margen una sola vez.
- Redondear hacia arriba el resultado local.
- Mantener coherencia entre catálogo, carrito y checkout.
- Centralizar el margen local en una única configuración editable.
- Mantener independiente el margen comercial de 3 % de Central One.
- No modificar integraciones de Binance, Mercado Pago, Supabase ni servicios del servidor.
- Mantener la consulta de cotizaciones exclusivamente en segundo plano.
- No mostrar indicadores técnicos, estados de carga ni valores de tasa en la interfaz pública.
- Conservar por moneda la última cotización válida si una consulta posterior falla.

## Criterios de aceptación

- Dado un equivalente local base, el resultado incluye exactamente el margen local configurado.
- Dado un precio USDT, el precio USDT mostrado no cambia.
- ARS, VES y COP usan la misma función de margen local.
- Catálogo, carrito y checkout muestran el mismo resultado local para la misma entrada.
- El margen local no se aplica sobre un resultado que ya contiene el margen.
- El resultado local se redondea hacia arriba.
- Cambiar la configuración local produce el mismo cambio consistente en las tres monedas.

## Exclusiones

- No se modifica el margen comercial USDT de Central One.
- No se modifican servicios del servidor, tipos de pago ni integraciones externas.
