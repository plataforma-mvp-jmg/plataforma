# ADR 0032 — Segregación de roles por módulo y vista de permisos

- Estado: aceptado (decisión del responsable, 2026-12-13)
- Fecha: 2026-12-13
- Relacionados: ADR 0004 (roles en YAML), ADR 0030 (acceso de desarrollo desde el registry), ADR-081 (roles desde Google Workspace)

## Contexto

Un módulo puede tener roles paralelos con datos compartidos. Ejemplo: `pagos`, donde los comerciales cargan
pagos y ven sus pendientes, y tesorería los gestiona. Los roles paralelos ya funcionan: el JWT del módulo trae
solo los roles de la persona en ese módulo y la plantilla exige un rol por ruta (`tieneRol` no tiene
jerarquía). Lo que faltaba:

1. **Segregación de funciones dentro del módulo.** Nada impedía que una persona tuviera `comercial` y
   `tesoreria` a la vez, es decir, cargar un pago y aprobarlo ella misma.
2. **Visibilidad de las asignaciones.** Para saber quién tiene qué rol había que leer el archivo de roles.

## Decisión

1. **`roles_incompatibles` en el registry.** Cada módulo declara pares de roles que una misma persona no puede
   tener: `roles_incompatibles: [[comercial, tesoreria]]`. Va en el registry y no en el `modulo.yaml` del
   repo del módulo porque el registry solo cambia por PR aprobado por Sistemas, y quien desarrolla el módulo
   no puede relajar su propia regla de segregación. Se valida: roles con formato de identificador, sin pares
   de un rol consigo mismo ni repetidos, como máximo 20.
2. **Falla cerrado al emitir roles.** `ProveedorRolesConRegistry` aplica los pares: si alguien tiene un par
   incompatible en un módulo, pierde **todos** sus roles en ese módulo hasta que se corrija la asignación.
   Quedarse con uno sería elegir por la persona. Se registra un aviso con el módulo y el par, sin email.
3. **Vista de permisos de solo lectura** (`GET /api/v1/permisos` y la pantalla "Permisos" del Shell):
   - `admin_plataforma` y `auditor` ven todos los módulos y las asignaciones huérfanas (roles sobre módulos
     inexistentes o retirados). La entrada del menú es para ellos.
   - El PO de un módulo (match entre `duenos.product_owner` y su cuenta de GitHub) ve solo sus módulos, en
     `/?vista=permisos`.
   - Cada consulta queda en el log con el `sub` de quien consultó.
   - Muestra las asignaciones crudas, con los conflictos marcados, para que se puedan corregir.
4. **No se asigna desde la plataforma.** La fuente de roles sigue siendo el proveedor: hoy el YAML local, en la
   versión corporativa los grupos `plat-*` de Google Workspace (ADR-081). Un editor propio necesitaría una
   base con auditoría y competiría con Workspace como fuente de verdad.

## Consecuencias

- Un módulo de pagos, compras o similar declara su par en el alta y la plataforma lo hace cumplir sin código en
  el módulo. El formulario "Nuevo módulo" tiene el campo "Roles incompatibles" (un par por línea); los pares van
  a la ficha y al cuerpo del PR de alta, así Sistemas los revisa junto con el riesgo.
- Si alguien queda con un par incompatible, pierde el acceso a ese módulo hasta que Sistemas o el PO corrijan
  la asignación. Es intencional: la vista de permisos lo muestra en rojo.
- `ProveedorRoles.listar()` es opcional. El proveedor de Google Workspace de la Fase 1.5 lo implementa con la
  Directory API; si no pudiera, la vista responde 503 y la segregación igual se aplica.
- La segregación entre roles de plataforma (`creador` y `revisor` sobre el mismo módulo) queda fuera de este
  ADR: la cubren los rulesets de GitHub (nadie aprueba su propio PR).
