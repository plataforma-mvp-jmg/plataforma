# ADR 0033 — El código de un módulo es solo para Sistemas y su responsable técnico

- Estado: aceptado (decisión del responsable, 2026-12-24)
- Fecha: 2026-12-24
- Relacionados: ADR 0024 (Studio), ADR 0030 (acceso de desarrollo desde el registry), ADR 0032 (segregación de roles)

## Contexto

`puedeEditar` dejaba trabajar un módulo en el Studio (abrir el workspace y pedir PR) a `admin_plataforma`, a su
responsable técnico y también a cualquier creador con un rol de uso en ese módulo (`lector`, `operador`...).
Tener permiso para usar una app no tiene que dar acceso a su código.

## Decisión

1. **Código y workspace:** solo `admin_plataforma` (Sistemas) y el responsable técnico del módulo según el
   registry. Se aplica en las tres puertas del Studio: la lista de módulos editables, abrir el workspace y pedir
   el PR (también al volver de GitHub).
2. **Roles de uso:** siguen dando acceso a la app publicada en el Shell, nada más.
3. **Ficha del catálogo:** queda visible para los creadores, así nadie duplica un módulo que ya existe.

## Consecuencias

- Para sumar a otra persona al desarrollo de un módulo hay que cambiar el responsable técnico en el registry, por
  PR aprobado por Sistemas. Si hace falta más de un desarrollador por módulo, se agrega un campo explícito al
  registry; no se vuelve a derivar del rol de uso.
- En GitHub, el equivalente es dar acceso a cada repo privado solo al equipo `sistemas` y al responsable técnico.
  Requiere repos privados con un plan que mantenga los rulesets y los environments con revisores; queda para
  la migración a la organización corporativa (Enterprise Cloud, ADR-096).
