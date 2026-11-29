# ADR 0023 — Gestor de workspaces: un contenedor por persona y módulo

- Estado: aceptado (prueba real 10/10 el 2026-11-29, `packages/workspaces/scripts/probar-gestor.mjs`)
- Fecha: 2026-11-29
- Relacionados: ADR 0019 (imagen), ADR 0020 (token), ADR 0021 (PR), ADR 0022 (red)

## Decisión

Paquete `@plataforma/workspaces` (`GestorWorkspaces`), que usa la API (I5-3b, parte 3) para crear,
arrancar, detener y renovar workspaces. Habla con Docker por su CLI, con argumentos separados y sin
shell; el token viaja por stdin, nunca en argumentos.

**Identidad del contenedor.** `ws-<módulo>-<hash10(sub)>`: estable para la misma persona y módulo,
sin exponer el `sub`, y con el formato que acepta la entrada de ADR 0022. Etiquetas
`plataforma.workspace`, `plataforma.modulo`, `plataforma.repo` y `plataforma.persona` (el hash).

**Qué repo.** Solo el que devuelve `repoParaWorkspace` (ADR 0020). Si el contenedor existente apunta
a otro repo, es un conflicto (409): no se reutiliza.

**Contenedor endurecido.** Red interna `plat-ws`, `--cap-drop ALL`, `no-new-privileges`, 4 GB de
memoria, 2 CPU, 1024 procesos, sin reinicio automático. code-server con `--auth none` (el acceso lo
controla la plataforma, ADR 0022).

**Volúmenes.** `<nombre>-codigo` para el repo (sobrevive a detener y reiniciar) y
`ws-claude-<hash>` por persona para la configuración y el login de Claude Code
(`CLAUDE_CONFIG_DIR`), compartido entre sus módulos: se loguea una sola vez. Los puntos de montaje
existen en la imagen con dueño `coder`, para que Docker inicialice los volúmenes con ese dueño.

**Credencial de git.** El gestor escribe el token de 1 hora en `/run/plataforma/gh-token` (tmpfs,
`coder`, modo 600), de forma atómica. Un *credential helper* de root fijo en la imagen lo entrega a
git solo para `https://github.com`. Claude Code tiene denegado leer `/run/plataforma`. Aun si el
agente lo leyera, el token solo sirve para git en ese repo: la API de GitHub está bloqueada por el
proxy (ADR 0022), `main` está protegido y la App no tiene permiso `workflows`.

**Renovación.** `renovarTokens()` reemplaza el token de todos los workspaces que corren; la API lo
llama cada 45 minutos (los tokens duran 60). Un fallo en uno no frena a los demás.

**Primera vez.** Clona el repo, configura el autor de los commits con el usuario de GitHub de la
persona (`<usuario>@users.noreply.github.com`, sin email real en repos públicos) y crea la rama
`ws/<usuario>`, que es la que el Studio usa para abrir el PR (ADR 0021).

## Verificación real (2026-11-29)

Con Docker, la red de ADR 0022 y la App real, en `modulo-tareas-piloto`: workspace creado; repo
clonado; rama `ws/<usuario>`; autor de commits correcto; token de `coder` con modo 600; **`git push`
de una rama con el token del gestor, a través del proxy**; push directo a `main` rechazado;
renovación; detener; limpieza de la rama remota. 10/10.

## Consecuencias

- Detener no borra: el código no empujado y la sesión de Claude quedan en los volúmenes. Borrar
  workspaces y volúmenes inactivos queda para un siguiente paso (política de retención).
- El gestor corre dentro del proceso de la API en el MVP (una sola PC). En la nube, se separa en un
  servicio propio con acceso a Docker o a la plataforma de contenedores, y la API solo le pide acciones.
- Los commits hechos con `git push` desde el workspace no van firmados, así que GitHub no les pone la
  marca "Verified" (los que crea la API de GitHub sí la llevan). La autoría que importa para SOX es
  la del PR (ADR 0021); la firma de commits queda como mejora.
