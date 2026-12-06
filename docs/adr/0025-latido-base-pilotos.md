# ADR 0025 — Latido diario de la base de los pilotos (MVP)

- Estado: aceptado (decisión del responsable, 2026-12-05)
- Fecha: 2026-12-05
- Relacionados: hallazgo 12 de I5 (`docs/bitacora-mvp-i5-studio.md` del proyecto)

## Contexto

La base de los módulos piloto está en un proyecto de Supabase en el plan gratuito, que se **pausa tras
7 días sin actividad**. El 2026-12-05 `modulo-tareas-piloto` quedó con `/ready` en 503 en staging y en
producción, y el deployer no pudo preparar la base de un despliegue. Nadie se enteró hasta revisar.

Opciones evaluadas: latido diario, plan pago de Supabase, Postgres local en la PC.

## Decisión

- **MVP: latido diario** desde GitHub Actions (`.github/workflows/latido-bases.yml`), no desde la PC:
  si la PC está apagada una semana, el latido sigue.
- Usuario de base propio, **`latido`**: solo `LOGIN` (sin superusuario, sin crear bases ni roles, sin
  heredar), límite de 2 conexiones y `statement_timeout` de 5 s. Hace `SELECT 1`; no se le otorga
  acceso a ninguna tabla. Su URL vive en el secret `LATIDO_DB_URL` del repo `plataforma`; las
  credenciales de administración no salen de la PC. Se crea y rota con
  `infra/local/crear-latido.ps1` (lo corre el responsable).
- Si el latido falla, GitHub avisa por mail: es la primera alerta de disponibilidad de la base.
- **Producción real: todo pasa al Postgres pago de la empresa** y este latido se elimina.

## Consecuencias

- Staging y producción de los pilotos comparten el **mismo proyecto** de Supabase (bases separadas).
  Aceptable para el MVP con datos sintéticos; en la migración al Postgres pago, separarlos.
- GitHub deshabilita los workflows programados de un repo público tras 60 días sin actividad en él;
  mientras se trabaje en `plataforma` no aplica.
- Falta todavía una alerta cuando `/ready` de un módulo falla (la plataforma corre en la PC, que
  GitHub no alcanza): queda como pendiente aparte.
