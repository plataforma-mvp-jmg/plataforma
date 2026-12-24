# ADR 0034 — El PR lo abre la plataforma; los Champions no necesitan cuenta de GitHub

- Estado: aceptado (decisión del responsable, 2026-12-24; Auditoría acepta la autoría registrada por la plataforma)
- Fecha: 2026-12-24
- Reemplaza: ADR 0021 (el PR lo abre la persona con su cuenta de GitHub)
- Relacionados: ADR 0020 (token del workspace), ADR 0030, ADR 0033, GOB-06

## Contexto

Con ADR 0021, cada persona que desarrollaba necesitaba una cuenta de GitHub para abrir su PR. En la versión
corporativa (GitHub Enterprise Cloud) cada cuenta es una licencia: con unos 60 Champions, 60 licencias. Pero
quien desarrolla en la plataforma no necesita GitHub: escribe en su workspace y Sistemas revisa.

Que Sistemas suba los cambios a mano no sirve: quien abre un PR figura como su autor y no puede aprobarlo, y
la historia de Git atribuiría el código a quien no lo escribió. Subirlo con la cuenta de un PO del equipo es
una cuenta compartida: varias personas actuando a través de una, con su token guardado.

## Decisión

1. **El PR lo abre la GitHub App del workspace**, con un token acotado al repo del módulo (código: lectura;
   PR: escritura). La rama la empujó el agente con su propio token (ADR 0020). Sin flujo OAuth, sin client secret.
2. **Identificador interno.** Cada persona tiene un `alias` en la fuente de roles (`ana-perez`). Es el autor de
   sus commits (`ana-perez <ana-perez@plataforma.invalid>`, un dominio reservado que no es un email), el
   responsable técnico en el registry y el que figura en el PR. Quien tiene cuenta de GitHub y no alias, figura
   con su cuenta.
3. **Trazabilidad.** El cuerpo del PR dice `Pedido por: <alias>`, y el log de la plataforma registra el `sub` de
   la sesión de Google. Solo se puede pedir revisión de la rama propia (`ws/<alias>`).
4. **Licencias de GitHub:** Sistemas (revisa, aprueba, administra) y un PO por equipo (aprueba la aceptación
   funcional en los environments). Los Champions, no. Las GitHub Apps no ocupan licencia.
5. **Sin datos personales** mientras los repos sean públicos (MVP): el alias, nunca el email.

## Consecuencias

- Como el autor del PR es el bot, cualquier revisor de Sistemas puede aprobarlo: la regla "nadie aprueba su
  propio PR" se cumple sin depender de quién lo sube.
- El Champion ve el PR desde el Studio. Mientras los repos sean públicos, el link abre en GitHub; con repos
  privados, el seguimiento (estado, checks, comentarios de la revisión) tiene que mostrarse en el Studio.
  Queda como próximo paso.
- Relacionar a cada Champion con el PO de su equipo (grupo de Google Workspace o equipo en la ficha) queda
  como próximo paso, para que el PO vea los pedidos de su gente.
- `WORKSPACE_APP_CLIENT_SECRET` y la Callback URL de la App ya no se usan.
