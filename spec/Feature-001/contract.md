# Feature-001 UI Interface Contract

**Status**: Approved | **Version**: 1.0.0

**Producer**: Módulos de interfaz pública

**Consumer**: Navegadores de escritorio y móviles

## Purpose

Define el comportamiento observable y accesible de la navegación, formularios, pestañas,
carrito y paneles laterales sin exponer detalles de implementación.

## Preconditions

- JavaScript disponible en el navegador.
- HTML válido y elementos asociados por identificador semántico.
- Los productos y cuentas existentes siguen disponibles mediante sus contratos actuales.

## Input

```text
Entrada del usuario:
- Teclado, puntero y gestos táctiles
- Selección de país
- Texto de búsqueda
- Datos de producto y cuenta
- Acción de abrir/cerrar panel
- Estado del sistema operativo para prefers-reduced-motion
```

## Output

```text
Resultado visible y asistivo:
- Estado de foco y navegación
- Panel abierto/cerrado
- Pestaña activa
- Error asociado al campo
- Estado vacío, cargando, disponible o deshabilitado
- Confirmación no bloqueante de acciones
```

## State transitions

| From | Event | To | Guard |
|------|-------|-----|-------|
| Página | Abrir carrito | Carrito visible | Hay disponibilidad de interfaz |
| Carrito visible | Escape o Cerrar | Página | Debe restaurarse el foco |
| Página | Abrir cuenta | Cuenta visible | Panel no bloqueado |
| Cuenta visible | Escape o Cerrar | Página | Debe restaurarse el foco |
| Pestaña activa | Seleccionar otra pestaña | Nueva pestaña activa | Solo un panel visible |
| Formulario válido | Enviar | Resultado confirmado o procesado | Conserva validación de negocio |
| Formulario inválido | Enviar | Primer campo inválido enfocado | Sin mutación |

## Failure behavior

| Condition | Stable error | HTTP or result status | Retry |
|-----------|--------------|-----------------------|-------|
| Campo obligatorio vacío | `Campo requerido: <nombre>` | Error local visible | Sí |
| Formulario incompleto | Indica primer campo pendiente | Sin mutación | Sí |
| Acción sin producto | `Agrega al menos un producto.` | Sin mutación | Sí |
| Navegador sin portapapeles | Texto del pedido disponible como alternativa | Acción local parcial | Sí |
| Estado vacío de búsqueda | `No encontramos ese juego.` | Sin error HTTP | Sí |

## Security and integrity

- No se habilitan desde el navegador pagos, aprobaciones, saldos ni privilegios.
- Los datos visibles siguen siendo validados por los límites de servidor existentes.
- Los mensajes no deben revelar datos sensibles ni respuestas internas.
- El foco debe ser restaurado sin ejecutar acciones adicionales.

## Acceptance examples

- GIVEN un usuario navega por teclado, WHEN abre el carrito, THEN el foco entra al panel y
  Escape lo cierra.
- GIVEN el usuario activa una pestaña, WHEN el panel cambia, THEN solo una pestaña y un
  contenido permanecen activos.
- GIVEN el usuario reduce movimiento, WHEN carga la página, THEN la nieve queda estática o
  invisible.
- GIVEN el usuario añade un producto móvil, WHEN abre el carrito, THEN el total y la acción
  principal permanecen visibles.

## Migration and rollback

- Migration: incorporar el contrato a la documentación aprobada y luego añadir tests, estilos
  y comportamiento de forma incremental.
- Rollback: revertir el lote visual o de interacción completo; no existen migraciones de datos
  ni cambios financieros.

