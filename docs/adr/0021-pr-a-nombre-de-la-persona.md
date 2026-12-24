# ADR 0021 — El PR de un workspace lo abre la persona, no el bot

- Estado: reemplazado por ADR 0034 (2026-12-24). Antes: aceptado (opción A, elegida por el responsable el 2026-11-29)
- Fecha: 2026-11-29
- Relacionados: ADR 0020 (token del workspace), GOB-06, R-7

## Contexto

El agente del workspace empuja su rama con un token de la GitHub App (ADR 0020). Si ese mismo bot
abriera el PR, GitHub lo registraría como autor: policy-check (GOB-06) y la regla de "nadie aprueba
su propio PR" verían al bot, no a la persona responsable del cambio.

Opciones evaluadas:

- **A. La persona abre el PR** desde la plataforma, con un token de usuario de la misma App.
- **B. El bot abre el PR** y declara al solicitante en el cuerpo; policy-check lo lee de ahí.

## Decisión

Opción A.

1. El agente commitea y empuja ramas `ws/...` con el token de la App (sin cambios respecto de ADR 0020).
2. En la plataforma, la persona pide abrir el PR (`POST /workspaces/pr`, con sesión y rol `creador`).
   La API valida el módulo con `repoParaWorkspace` y la rama (`ws/...`), guarda la transacción en una
   cookie firmada de 10 minutos atada a la sesión y redirige a la autorización de la App en GitHub,
   sugiriendo la cuenta asociada (`login=`). La primera vez GitHub pide consentimiento; después no.
3. En el callback la API canjea el código por un **token de usuario**, comprueba con `GET /user` que
   la cuenta sea la asociada en `roles.local.yaml` (`github:`), abre el PR con ese token y **revoca
   el token** (`DELETE /applications/{client_id}/token`) en todos los casos. No se guarda.
4. El PR queda con la persona como autora (GitHub muestra además que se hizo "vía" la App).
   GOB-06, CODEOWNERS y la aprobación independiente siguen sin cambios.

5. **Declaración de IA (GOB-06)**: la plataforma escribe la sección "Asistencia de IA" con
   `Herramienta: claude-code` (el Studio siempre usa Claude Code) y el alcance que indique la persona
   (`todo` por defecto, o `parcial`). Va al principio del cuerpo: policy-check lee la primera
   sección, así que un texto de la persona no la puede reemplazar.

## Verificación real (2026-11-29)

`modulo-tareas-piloto` #21, desde la rama `ws/prueba-pr` (commit del bot de la App):

- Autor del PR: `jmgarciarivoiro-tita` (la persona). Revisión pedida a `sistemas` como code owner.
- Merge bloqueado hasta la aprobación independiente, CodeQL y checks.
- Hallazgo: el cuerpo no traía la sección "Asistencia de IA" y GOB-06 falló. Corregido con el punto 5.

## Por qué no B

El solicitante quedaría en un texto editable del PR: evidencia más débil para SOX y un cambio de
lógica en policy-check. A usa la autoría que ya registra GitHub.

## Seguridad

- `POST` + cookie de sesión `SameSite=Lax`: otro sitio no puede disparar un PR a nombre de alguien.
- `state` aleatorio y transacción firmada atada al `sub` de la sesión: un callback ajeno se rechaza.
- Roles y módulo se vuelven a comprobar en el callback (si cambiaron en el medio, no sigue).
- Una cuenta de GitHub por persona en roles (sin repetidos), para que la autoría no sea ambigua.
- El token de usuario solo puede lo que la persona **y** la App pueden a la vez (contents y PRs);
  no se loguea y se revoca al terminar.
- El cuerpo del PR no lleva datos personales (los repos del MVP son públicos, P7).

## Consecuencias

- Configuración nueva: `WORKSPACE_APP_CLIENT_ID`, `WORKSPACE_APP_CLIENT_SECRET` (client secret de la
  App, solo en `.env` local) y la Callback URL `…/workspaces/pr/callback` en la App.
- Cada creador necesita `github:` en roles. En Fase 1.5 sale del directorio corporativo.
- Falta la UI (botón en el Studio): llega con el workspace manager (I5-3b).
