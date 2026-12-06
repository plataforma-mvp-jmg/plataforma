# ADR 0029 — Latido de los deployers

- Estado: aceptado (decisión del responsable, 2026-12-06)
- Fecha: 2026-12-06
- Relacionados: ADR 0017 (deployer como tarea programada), ADR 0027 (alerta de módulos caídos)

## Contexto

El 2026-12-06 los dos deployers estaban detenidos desde las 06:33 UTC y nadie se enteró: las tareas
programadas figuraban "Listas" pero no corrían. Mientras tanto no se desplegaba nada y la alerta de
módulos (ADR 0027), que corre dentro del deployer, tampoco podía avisar. Hace falta un control que viva
**fuera** de la PC.

## Decisión

1. **Latido**: en cada vuelta de vigilancia (5 minutos) el deployer guarda la hora en la variable de
   Actions `DEPLOYER_LATIDO_<ENTORNO>` del repo `plataforma`. Token aparte con solo
   `actions_variables: write`; sin ese permiso lo informa una vez en el log y sigue.
2. **Vigilancia en GitHub** (`.github/workflows/vigilar-deployers.yml`, cada 30 minutos, solo con
   `issues: write` del `GITHUB_TOKEN`): si un latido tiene más de 20 minutos abre **un** issue
   `[alerta] el deployer de <entorno> no reporta` (no repite) y lo cierra cuando vuelve a latir.
3. **Rearranque**: la tarea programada, además de arrancar al iniciar sesión, se intenta arrancar cada
   5 minutos. Con `IgnoreNew`, si ya corre no pasa nada; si terminó, vuelve sola.

## Consecuencias

- Requiere agregar a la App `plataforma-mvp-jmg-deployer` el permiso **Variables: Read and write**.
- Las tareas siguen corriendo solo con la sesión iniciada, porque Docker Desktop solo corre así. Con la
  PC apagada o sin sesión, el issue se abre (una vez) y se cierra al volver: es el comportamiento buscado.
- En la nube, el deployer corre como servicio con reinicio automático y este latido se mantiene.
