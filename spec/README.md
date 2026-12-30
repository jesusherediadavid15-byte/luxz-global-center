# Especificaciones aprobadas

Cada cambio funcional o de interfaz debe tener una carpeta correlativa dentro de `spec/`
con el formato `Feature-XXX`.

| Especificación | Estado | Contenido |
|---|---|---|
| [Feature-001](./Feature-001/spec.md) | Aprobada | Mejoras de accesibilidad e interfaz |
| [Feature-002](./Feature-002/spec.md) | Aprobada | Despliegue en Cloudflare Workers con Static Assets |
| [Feature-004](./Feature-004/spec.md) | Aprobada | Margen local de precios ARS, VES y COP |

Los contratos propios de una feature viven dentro de su carpeta `Feature-XXX/`.
Los contratos compartidos o transversales continúan en [contracts/](./contracts/).
