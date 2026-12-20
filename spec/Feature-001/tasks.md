# Tareas de mejoras de interfaz

**Feature:** Feature-001
**Estado:** Completado
**Spec:** [spec.md](./spec.md)
**Plan:** [plan.md](./plan.md)

## T-01 — Skip link y foco global

- Añadir enlace de salto al contenido.
- Aplicar `:focus-visible` a enlaces, botones, campos y controles.
- Verificar jerarquía h1-h3.

## T-02 — Comportamiento del carrito

- Implementar apertura/cierre con Escape.
- Implementar trampa de foco y retorno al control que abrió el panel.
- Mantener el fondo bloqueado mientras el panel esté abierto.

## T-03 — Comportamiento de cuenta

- Implementar apertura/cierre con Escape.
- Implementar trampa de foco y retorno al control que abrió el panel.
- Mantener sincronizada la pestaña activa y su contenido.

## T-04 — Validación de formulario

- Sustituir bloqueos `alert()` por errores visibles.
- Asociar errores con campos.
- Ubicar el foco en el primer error.
- Conservar el texto escrito tras una validación fallida.

## T-05 — Estados del catálogo

- Diferenciar disponible, próximamente y deshabilitado.
- Añadir texto alternativo correcto a cada imagen.
- Reservar dimensiones para evitar cambios bruscos de diseño.

## T-06 — Carrito móvil

- Mantener total y acción principal visibles.
- Revisar desbordes horizontal y vertical.
- Añadir estado vacío con regreso al catálogo.

## T-07 — Movimiento reducido

- Desactivar nieve y animaciones decorativas con `prefers-reduced-motion`.
- Eliminar transiciones que no sean compositor-friendly.

## T-08 — Pulido visual

- Reducir ornamentos que compiten con el héroe.
- Unificar prioridades de botones.
- Revisar contraste y estados hover/active/focus.

## T-09 — Validación final

- Ejecutar tests.
- Ejecutar build y type-check.
- Ejecutar smoke HTTP.
- Revisar teclado y móvil.

## Estado de ejecución

| Tarea | Estado | Evidencia |
|---|---|---|
| T-01 | Completada | Skip link, foco visible y jerarquía revisados |
| T-02 | Completada | Escape, retorno de foco, bloqueo de fondo y estado vacío probados |
| T-03 | Completada | Pestañas con selección y navegación por flechas probadas |
| T-04 | Completada | Error de pedido junto al campo y foco al primer error probado |
| T-05 | Completada | Logotipos con dimensiones, texto alternativo y estados disponibles revisados |
| T-06 | Completada | Carrito móvil y regreso al catálogo probados a 320 px |
| T-07 | Completada | Nieve desactivada con movimiento reducido |
| T-08 | Completada | Estados hover/focus/disabled y ornamentos ajustados |
| T-09 | Completada | Tests, build, type-check y smoke HTTP aprobados |

