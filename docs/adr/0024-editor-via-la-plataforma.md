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

## Actualización 2026-11-30: pantalla del Studio y alcance por módulo

- **Qué módulos puede trabajar cada persona:** los vigentes del registry en los que tiene **algún
  rol** (archivo de roles), o todos si es `admin_plataforma`. Se aplica en la lista
  (`GET /workspaces`), al abrir, detener, entrar al editor (HTTP y WebSocket) y abrir el PR: si le
  quitan el rol en el módulo, pierde también el editor ya abierto. Un creador no propone cambios en
  módulos ajenos; igual los revisaría Sistemas, pero no tiene sentido habilitarlo.
- **Pantalla del Studio en el Shell** (solo para creadores): tus módulos con el estado del workspace
  y los botones *Abrir editor* (pestaña nueva), *Detener* y *Abrir PR* (formulario con título,
  descripción y cuánto hizo la IA → autorización en GitHub → el PR a tu nombre).
- **Riesgo conocido, origen compartido:** el editor se sirve desde el mismo origen que la plataforma
  (`/studio/w/...`). La cookie de sesión es HttpOnly y el editor es nuestro (las extensiones corren del
  lado del servidor), pero código que corriera en el navegador del editor podría hacer pedidos a la API
  con la sesión de la persona. En la nube, los workspaces van en un subdominio propio
  (`ws.<dominio>`) con su propia cookie, para aislar los orígenes.
