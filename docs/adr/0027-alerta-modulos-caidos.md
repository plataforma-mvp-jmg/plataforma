# ADR 0027 — Alerta cuando un módulo desplegado deja de responder

- Estado: aceptado (decisión del responsable, 2026-12-06)
- Fecha: 2026-12-06
- Relacionados: ADR 0025 (latido de la base), hallazgo 12 de I5

## Contexto

El 2026-12-05 la base de Supabase se pausó y `tareas-piloto` quedó con `/ready` en 503 en staging y en
producción. Nadie se enteró hasta revisar a mano. Los contenedores corren en la PC de la plataforma
(`127.0.0.1`), así que un chequeo desde GitHub Actions no llega a ellos.

## Decisión

- **El deployer vigila** (`apps/deployer/src/vigilancia.ts`): cada `VIGILANCIA_SEG` (300 s por
  defecto; `0` la desactiva) consulta `/ready` de cada módulo del mapa de despliegues de su entorno.
- **Alerta tras 3 fallas seguidas** (`VIGILANCIA_UMBRAL`; más de 10 minutos caído), para no alertar por
  un reinicio, un despliegue o un corte corto de internet de la PC. Era 2 hasta el 2026-12-07: en el primer
  día hubo tres alertas de 5 minutos, todas por cortes de internet (tareas usa la base de Supabase).
- **Canal: un issue en el repo `plataforma`** (`AVISOS_REPO`) titulado `[alerta] <módulo> no responde
  en <entorno>`. GitHub avisa por mail a quien mira el repo. Si ya hay uno abierto con ese título (por
  ejemplo, tras reiniciar el deployer), se reutiliza. Al volver a responder, se comenta y se cierra.
- **Permiso nuevo en la App del deployer: Issues (write).** Se pide en un token aparte, solo con
  `issues` y `metadata`; los tokens de despliegue no cambian. Sin ese permiso, el deployer lo dice en
  el log, desactiva las alertas y sigue vigilando.
- El issue no lleva datos sensibles: módulo, entorno, código HTTP o motivo y la hora.
- El estado queda en `infra/local/estado/salud.<entorno>.json` (fuera de Git) para mostrarlo después
  en el inicio del Shell.

## Consecuencias

- Si la PC está apagada no hay alerta (tampoco hay módulos): la alerta cubre caídas con la PC encendida.
  En la nube, el mismo vigilante corre junto al deployer.
- Si un módulo vuelve mientras el deployer está detenido, el issue queda abierto hasta la próxima caída
  y recuperación, o hasta que alguien lo cierre.
