# Estados logísticos

```mermaid
stateDiagram-v2
  [*] --> OFFERED: publicar un pedido listo
  [*] --> ASSIGNED: asignación directa
  OFFERED --> ASSIGNED: primera aceptación válida
  OFFERED --> CANCELLED: retirar o reemplazar
  ASSIGNED --> COMPLETED: confirmar entrega
  ASSIGNED --> CANCELLED: cancelar o reasignar
  COMPLETED --> CANCELLED: deshacer antes de liquidar
```

El tablero conserva LISTO y EN_CAMINO como pasos operativos. La app requiere EN_CAMINO para finalizar. Cada reasignación tiene un identificador propio y conserva el trabajo anterior para auditoría.
