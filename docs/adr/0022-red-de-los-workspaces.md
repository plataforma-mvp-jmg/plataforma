# ADR 0022 — Red de los workspaces: sin salida directa, lista blanca y entrada solo vía la API

- Estado: aceptado (verificado en la PC el 2026-11-29 con `probar-red.ps1`: 17/17)
- Fecha: 2026-11-29
- Relacionados: ADR 0019 (imagen), ADR 0020 (token), ADR 0021 (PR), SEG-16

## Contexto

Cada workspace es un contenedor con code-server y Claude Code que trabaja sobre el código de un módulo.
Dos decisiones del responsable (2026-11-29):

1. **Salida a internet por lista blanca** (SEG-16): el agente no debe poder mandar código ni datos a
   sitios arbitrarios.
2. **Acceso al editor vía la plataforma**: detrás del login de Google y de los roles, sin contraseña
   propia del contenedor.

Restricción de Docker: un contenedor que solo está en una red `--internal` no tiene salida, pero
tampoco puede publicar puertos hacia la PC.

## Decisión

| Pieza | Qué es | Redes |
|---|---|---|
| `plat-ws` | Red **interna** (sin ruta a internet) | — |
| `plat-ws-externa` | Red normal, solo para los dos proxies | — |
| Workspaces `ws-*` | code-server + Claude Code | solo `plat-ws` |
| `plat-ws-salida` | squid con lista blanca | `plat-ws` + `plat-ws-externa` |
| `plat-ws-entrada` | nginx, publicado en `127.0.0.1:8090` | `plat-ws` + `plat-ws-externa` |

**Salida.** El workspace no tiene ruta propia: solo alcanza el proxy (`HTTPS_PROXY`, también en el
bloque `env` de `managed-settings.json`). El proxy admite solo `CONNECT` al 443 y solo a:

| Dominio | Para qué |
|---|---|
| `api.anthropic.com` | Modelo |
| `claude.ai`, `platform.claude.com` | Login con suscripción y canje/renovación del token |
| `github.com` | `git push`/`fetch` del repo del módulo |
| `registry.npmjs.org` | `pnpm install` |

Fuente: [requisitos de red de Claude Code](https://code.claude.com/docs/en/network-config). Lo
opcional queda apagado desde `managed-settings.json`: `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`
(telemetría y reportes), `DISABLE_AUTOUPDATER`, `ENABLE_CLAUDEAI_MCP_SERVERS=false` (conectores de
claude.ai) y `CLAUDE_CODE_DISABLE_ARTIFACT`. No se hace inspección TLS.

**Entrada.** La API (con sesión y roles) reenvía a `127.0.0.1:8090/w/<contenedor>/...` con la cabecera
`X-Plataforma-Entrada` (secreto compartido en `infra/local/.env`). nginx rechaza sin el secreto, solo
reenvía a nombres `ws-*`, quita la cabecera antes de pasarla y soporta WebSockets. code-server corre
con `--auth none`: el control de acceso es el de la plataforma.

**Auditoría.** `access.log` de squid en el volumen `plat-ws-salida-logs`: cada pedido y cada rechazo
(`TCP_DENIED`) con hora e IP del contenedor.

## Verificación (2026-11-29, `infra/workspace/red/probar-red.ps1`)

Desde dentro de un workspace (fetch de Node y git, como el agente): sale a los 5 hosts permitidos;
bloquea `example.com`, `api.github.com`, `raw.githubusercontent.com`, `pastebin.com`, HTTP sin TLS
y `gitlab.com` vía git; sin proxy no hay salida (`EAI_AGAIN`). Desde la PC: entrada con secreto → 200;
sin secreto o con otro → 403; hacia un contenedor que no es `ws-*` → 404. 17/17. Los 6 rechazos
quedaron en el `access.log`.

## Consecuencias

- `api.github.com` está bloqueado: el agente no usa la API de GitHub (el PR lo abre la persona desde
  la plataforma, ADR 0021). `gh` queda inútil dentro del workspace, que es lo buscado.
- Fuera de la lista no hay paquetes de otros registros ni descargas de binarios en `postinstall` que
  vayan a otros hosts: si un módulo lo necesita, se evalúa y se agrega acá (cambio revisado por Sistemas).
- El secreto de la entrada se ve con `docker inspect` en la PC. Aceptable en el MVP (una sola PC,
  administrada por Sistemas); en la nube, va a un gestor de secretos.
- El agente sí puede leer código público de `github.com` (repos públicos). Para impedirlo habría que
  filtrar por ruta con inspección TLS: fuera del alcance del MVP.
- La CI construye las dos imágenes: el build valida `squid.conf` (`squid -k parse`) y nginx (`nginx -t`).
  Dependabot actualiza sus digests junto con los del workspace.
