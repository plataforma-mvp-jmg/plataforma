# ADR 0024 — El editor del workspace se usa a través de la plataforma

- Estado: aceptado (prueba en el navegador pendiente)
- Fecha: 2026-11-29
- Relacionados: ADR 0021 (PR), ADR 0022 (red y entrada), ADR 0023 (gestor)

## Decisión

La API expone el Studio:

| Ruta | Qué hace |
|---|---|
| `GET /workspaces/:modulo` | Estado del workspace de la persona en ese módulo |
| `POST /workspaces/:modulo/abrir` | Lo crea o arranca (gestor, ADR 0023) y devuelve la URL del editor |
| `POST /workspaces/:modulo/detener` | Lo detiene (no borra) |
| `/studio/w/<nombre>/…` | El editor (code-server), por HTTP y WebSocket |

**Control de acceso, en cada request y en cada WebSocket:** sesión válida, rol `creador`, cuenta de
GitHub asociada en roles y **que el workspace sea de la persona** (el hash de su nombre es el de su
`sub`). Un workspace ajeno responde 404, igual que uno inexistente. Las acciones son `POST` con la
cookie `SameSite=Lax`: otro sitio no puede crear ni detener workspaces a nombre de alguien.

**HTTP** con `@fastify/reply-from` (como el gateway de módulos). **WebSocket** con un manejador
propio sobre el evento `upgrade` del servidor: valida la cookie de sesión firmada con la misma regla
y recién entonces abre la conexión hacia la entrada. Se eligió no sumar `@fastify/http-proxy`: su
manejo de WebSocket es independiente de los hooks de sesión y el control de acceso tenía que quedar
explícito. Hacia la entrada (ADR 0022) se agrega el secreto compartido y se quitan `cookie`,
`authorization` y cualquier `x-plataforma-entrada` que mande el navegador. Las respuestas del editor
no pueden fijar cookies en el dominio de la plataforma.

**Renovación de tokens.** La API llama a `renovarTokens()` cada 45 minutos (ADR 0023).

**Apagado.** Las conexiones WebSocket vivas se cierran en `preClose`; si no, el apagado ordenado las
esperaría indefinidamente (hallazgo de los tests).

## Consecuencias

- El Studio funciona con `pnpm dev` en la PC (la API necesita la CLI de Docker). La API en Docker
  (compose) no tiene acceso a Docker: ahí el Studio queda deshabilitado (503), a propósito.
- Configuración: `WORKSPACE_APP_KEY_PATH`, `WORKSPACE_ENTRADA_SECRETO` (lo genera
  `levantar-red.ps1`), y opcionales `WORKSPACE_IMAGEN` y `WORKSPACE_ENTRADA_URL`.
- Falta la pantalla del Studio en el Shell (botones "Abrir editor", "Detener" y "Abrir PR").
