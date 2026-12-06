# ADR 0026 — Estilo visual "Soft Glass Bento" del Shell y el Studio

- Estado: aceptado (decisión del responsable, 2026-12-06, sobre la maqueta aprobada)
- Fecha: 2026-12-06
- Relacionados: ADR 0006 (Shell y CSP), ADR 0024 (Studio)

## Contexto

El Shell usaba Mantine casi sin tema (`primaryColor: 'blue'`) y el inicio era un saludo centrado.
Se evaluaron tres direcciones (vidrio sutil con tarjetas bento, Emerald Bento, marca corporativa)
y el responsable eligió **Soft Glass Bento** con la paleta `#F4F6F9 · #FFFFFF · #DFE5EC · #94A3B8 ·
#334155 · #111827`, Inter para texto y Manrope para títulos.

## Decisión

- **Vidrio solo en la estructura** (encabezado, menú, tarjetas): fondo blanco al 62 % con
  `backdrop-filter`. Tablas, cifras y formularios van sobre superficies sólidas para que se lean bien.
  Sin soporte de desenfoque o con *reducir transparencia*, el vidrio pasa a blanco sólido.
- **Tema en `apps/shell/src/tema.ts`** (color `pizarra` de 10 tonos, radios, sombras, tipografías) y
  estilos globales en `apps/shell/src/estilos.css`. Por ahora el único consumidor es el Shell (el
  Studio vive dentro); se extrae a un paquete compartido cuando la plantilla de módulos lo adopte
  (repo aparte: requiere publicarlo o versionar los tokens).
- **Fuentes servidas desde el mismo origen** con `@fontsource-variable/inter` y
  `@fontsource-variable/manrope` (versiones exactas). La CSP del Shell (`default-src 'self'`) no se
  toca: no se usa Google Fonts. El navegador baja solo los subconjuntos que necesita (`unicode-range`).
- **Inicio tipo bento**: tarjetas de los módulos del usuario (producción primero), tarjeta del Studio
  para creadores y cuántos módulos hay en cada etapa. Solo datos reales: sin métricas inventadas.
- `GET /api/v1/shell/modulos` agrega `area`, `estado` y `riesgo` del registry. No son sensibles: la
  persona ya tiene rol en el módulo y esos datos están en el repo público del registry.
- El estado del módulo en el menú se marca con un punto de color **y** una etiqueta accesible (no
  depende solo del color). Contraste de textos ≥ 4.5:1.

## Pendiente

- Modo oscuro (hoy `forceColorScheme="light"`).
- Aplicar el tema a la plantilla de módulos, para que los módulos dentro del Shell se vean iguales.
- Buscador de módulos en el encabezado.
