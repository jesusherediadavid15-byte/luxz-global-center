# Especificación de mejoras de interfaz

**Feature:** Feature-001
**Estado:** Aprobada
**Versión:** 1.0.0
**Alcance:** Página pública, catálogo, carrito, cuenta y paneles laterales
**Fuente visual:** Auditoría realizada el 2026-12-20
**Fecha de aprobación:** 2026-12-20

## Objetivo

Mejorar la accesibilidad, claridad de interacción y consistencia visual de LUXZ GLOBAL CENTER
sin cambiar las reglas comerciales, los precios, los métodos de pago ni el estado actual de
los pagos como función no habilitada.

## Requisitos funcionales

### RF-01 Navegación accesible

- Debe existir un enlace visible al foco que permita saltar al contenido principal.
- Todos los controles con función deben tener un estado de foco visible.
- Los paneles laterales deben permitir cerrar con Escape.
- Al cerrar el carrito o la cuenta, el foco debe volver al control que los abrió.
- Los paneles no deben permitir que el foco interactúe con el fondo mientras estén abiertos.

### RF-02 Formularios y validación

- Los campos deben conservar sus etiquetas visibles o asociadas.
- Los errores deben aparecer junto al campo afectado y anunciarse al usuario.
- Los campos inválidos deben recibir una descripción textual de qué corregir.
- Al intentar enviar un formulario inválido, el foco debe ubicarse en el primer error.
- La copia y el pegado no deben bloquearse.

### RF-03 Pestañas de cuenta

- Las pestañas deben exponer su estado actual a tecnologías de asistencia.
- Deben ser operables con teclado y mantener una sola pestaña activa.
- La navegación debe sincronizarse con el estado visible del panel.
- Los botones continuarán ejecutando acciones y no serán usados como enlaces.

### RF-04 Carrito móvil

- En ancho móvil, el total y la acción principal deben permanecer visibles en una zona fija del panel.
- La interfaz debe permitir quitar productos y cambiar país sin perder el contexto.
- El estado vacío debe ofrecer una acción clara para volver al catálogo.

### RF-05 Estados visuales

- Comprar, Próximamente, Sin disponibilidad y seleccionado deben tener estilos distintos.
- Los estados deshabilitados deben explicar por qué no pueden usarse.
- Los estados de carga deben terminar visualmente con `…`.
- Los mensajes del sistema deben indicar el siguiente paso.

### RF-06 Movimiento y preferencias del usuario

- La nieve decorativa debe desactivarse cuando `prefers-reduced-motion: reduce` esté activo.
- Las transiciones de interfaz deben limitarse a propiedades compatibles con composición visual.
- No debe haber animación continua que compita con el contenido principal.

### RF-07 Jerarquía visual

- El héroe debe conservar el título, la descripción y una acción principal.
- Los ornamentos decorativos deben reducirse si perjudican el contraste o la legibilidad.
- Los botones primarios deben tener una única prioridad visual dentro de cada vista.
- Los encabezados deben mantener una escala consistente: h1 principal, h2 secciones y h3 subsecciones.

### RF-08 Imágenes y carga

- Las imágenes de juegos deben declarar dimensiones y conservar el espacio reservado.
- Las imágenes fuera de la primera pantalla deben cargar de forma diferida.
- La imagen seleccionada debe tener texto alternativo correspondiente al juego.

## Criterios de aceptación

| ID | Condición | Resultado esperado |
|---|---|---|
| AC-01 | Usuario navega con Tab desde el inicio | El enlace para saltar al contenido aparece y lo lleva al `<main>` |
| AC-02 | Usuario abre el carrito con teclado | El foco entra al panel y puede moverse entre sus controles |
| AC-03 | Usuario pulsa Escape con el carrito abierto | El panel se cierra y el foco vuelve a “Mi cuenta” o “Carrito”, según corresponda |
| AC-04 | Usuario activa una pestaña de cuenta | Se anuncia la pestaña activa y solo muestra su panel asociado |
| AC-05 | Usuario intenta copiar el pedido sin campos obligatorios | Se indica el campo faltante junto al formulario y el foco se desplaza allí |
| AC-06 | Usuario reduce movimiento desde su sistema | No se ejecuta la animación de nieve ni movimiento decorativo |
| AC-07 | Usuario abre el catálogo en móvil | Los productos, precios y botones permanecen legibles sin desbordes horizontales |
| AC-08 | Usuario abre el carrito en móvil | Total y acción principal permanecen visibles mientras se desplaza el contenido |
| AC-09 | Usuario busca un juego inexistente | Se muestra un estado vacío con texto claro y sin romper la cuadrícula |
| AC-10 | Una imagen de juego tarda en cargar | Su espacio sigue reservado y no provoca desplazamiento brusco |

## Fuera de alcance

- Integrar pagos reales, Binance, Mercado Pago o webhooks.
- Acreditar saldos, confirmar depósitos o cambiar estados financieros desde el navegador.
- Crear nuevas funciones de cuenta, monedero o catálogo.
- Cambiar la arquitectura, los datos de los juegos o los precios existentes.
- Implementar rediseño completo de identidad visual o cambio de productos.

## Riesgos e impacto

- Los cambios de foco y apertura pueden modificar el comportamiento actual de modales.
- Las mejoras visuales pueden ocultar información si no conservan el contraste.
- Un CSS global excesivo puede afectar ambos paneles y el catálogo.
- Las nuevas validaciones deben conservar el estado de datos ya escrito.

## Contratos afectados

- Nuevo contrato local de la feature: [contract.md](./contract.md).
- El contrato CI debe comprobar que los nuevos tests de interfaz o checks DOM pueden ejecutarse
  en el entorno existente.

## Resultado de aprobación

La especificación fue aprobada con el alcance completo definido anteriormente.
La implementación deberá comenzar por la Fase 1 y seguir el plan aprobado sin ampliar
el alcance ni modificar comportamiento financiero.

