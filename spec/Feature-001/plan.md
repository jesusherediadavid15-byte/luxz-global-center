# Plan de implementación de mejoras de interfaz

**Feature:** Feature-001
**Estado:** Completado
**Especificación:** [spec.md](./spec.md)
**Contrato:** [contract.md](./contract.md)

## Fase 1 — Fundaciones accesibles

Objetivo: corregir navegación y foco antes de cualquier rediseño visual.

Tareas:

1. Añadir enlace de salto al contenido principal.
2. Crear estilos globales de foco visible y no reemplazar outlines sin alternativa.
3. Implementar apertura, cierre, Escape y retorno de foco para cuenta y carrito.
4. Añadir trampa de foco y bloqueo del fondo mientras un panel está abierto.
5. Convertir las pestañas de cuenta en una implementación accesible o una navegación normal.

Evidencia:

- Prueba manual con Tab, Shift+Tab y Escape.
- Prueba automatizada donde exista una infraestructura DOM viable.
- Build y type-check.

## Fase 2 — Validación y mensajes

Objetivo: reemplazar validaciones bloqueantes por feedback cercano y recuperable.

Tareas:

1. Crear una utilidad compartida de estado de error para formularios.
2. Asociar errores a campos y mover foco al primer campo inválido.
3. Sustituir `alert()` por mensajes visibles dentro del flujo.
4. Mantener el comportamiento actual de copiar pedido como alternativa.
5. Añadir estados de carga y éxito consistentes.

Evidencia:

- Casos de producto vacío, ID faltante, nombre faltante y Roblox incompleto.
- Casos de portapapeles disponible y no disponible.
- Sin mutaciones financieras ni cambios de servidor.

## Fase 3 — Cuenta y carrito móvil

Objetivo: mejorar la usabilidad sin alterar datos ni autorización.

Tareas:

1. Hacer persistente el área de total y acción principal en el carrito móvil.
2. Evitar desbordes horizontales y revisar tamaños táctiles.
3. Reducir densidad visual de los paneles de cuenta.
4. Añadir acciones claras en estados vacíos.
5. Mantener sincronizado el país del catálogo y del carrito.

Evidencia:

- Revisión responsive en móvil y escritorio.
- Prueba de carrito vacío y carrito con varios productos.
- Prueba de paneles con contenido largo.

## Fase 4 — Pulido visual

Objetivo: ajustar la identidad sin acumular decoración.

Tareas:

1. Reducir el efecto continuo de nieve o desactivar variantes decorativas.
2. Reforzar estados disponibles, próximos y deshabilitados.
3. Añadir dimensiones reservadas a imágenes de juegos.
4. Revisar jerarquía del héroe y remover ornamentos redundantes.
5. Unificar estados hover, active y focus.

Evidencia:

- Revisión visual antes/después.
- Revisión con movimiento reducido.
- Build, smoke y tests existentes.

## Estrategia de pruebas

### Automatización mínima

- Tests unitarios de validación y utilidades compartidas.
- Tests de construcción del catálogo con datos existentes.
- Build TypeScript y Vite.
- Smoke HTTP existente.

### Pruebas manuales

- Teclado completo en escritorio.
- Voz de tecnologías de asistencia disponible en el entorno.
- Vista móvil estrecha y panel con contenido largo.
- Navegadores modernos de Windows y móvil.

## Orden de ejecución

1. Fase 1.
2. Fase 2.
3. Fase 3.
4. Fase 4.
5. Validación ampliada y revisión final.

## Mapeo de requisitos a tareas

| Requisito | Tareas |
|---|---|
| RF-01 Navegación accesible | T-01, T-02, T-03 |
| RF-02 Formularios y validación | T-04 |
| RF-03 Pestañas de cuenta | T-03 |
| RF-04 Carrito móvil | T-06 |
| RF-05 Estados visuales | T-05, T-08 |
| RF-06 Movimiento reducido | T-07 |
| RF-07 Jerarquía visual | T-01, T-08 |
| RF-08 Imágenes y carga | T-05 |

## Migración y reversión

- Los cambios son locales a HTML, CSS y módulos TypeScript.
- No requieren migración de base de datos.
- Cada fase debe entregarse como lote pequeño y reversible.
- Si una fase falla, revertir únicamente sus archivos sin alterar Supabase ni precios.

