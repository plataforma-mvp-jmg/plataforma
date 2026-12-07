# ADR 0030 — Acceso de desarrollo desde el registry

- Estado: aceptado (decisión del responsable, 2026-12-07)
- Fecha: 2026-12-07
- Relacionados: ADR 0004 (roles en YAML), ADR 0024 (Studio), ADR 0028 (alta desde el Studio)

## Contexto

Después de aprobar el alta de un módulo (ADR 0028), quien lo pidió no lo veía en su Studio hasta que
Sistemas le agregara un rol en `roles.local.yaml`. Era un paso manual que no agrega control: el alta ya
pasó por la revisión de Sistemas, y la ficha dice quién es el responsable técnico.

Además, la API leía el registry del clon local de `plataforma`, que puede estar en otra rama o sin
actualizar: un alta mergeada en GitHub no se veía hasta un `git pull`.

## Decisión

1. **Acceso de desarrollo derivado del registry.** `ProveedorRolesConRegistry` envuelve al proveedor de
   roles: si la persona tiene rol `creador` y cuenta de GitHub asociada, suma en `desarrollo` los módulos
   (no retirados) donde figura como `duenos.responsable_tecnico`. `puedeEditar` lo acepta: el módulo
   aparece en el Studio y se puede abrir el editor y pedir PRs.
2. **No da roles sobre los datos del módulo** (`lector`, `operador`, ...). Esos siguen en el archivo de
   roles y los asigna el PO o Sistemas: quien desarrolla no gana acceso a datos productivos por serlo.
3. **Registry vivo desde GitHub**: la API lee `registry/*.yaml` de `main` (árbol + blobs que cambiaron)
   al arrancar y cada 2 minutos, con un token de la App del workspace acotado a `plataforma` y solo
   lectura. Un archivo inválido se ignora y se registra; si GitHub no responde, se usa lo último leído o
   el clon local.

## Consecuencias

- La autorización para desarrollar un módulo queda en un único lugar revisado (el registry, por PR).
  Cambiar el responsable técnico es un PR al registry.
- Entre el merge del alta y la creación del repo por el aprovisionador pasan unos minutos: si se abre el
  editor antes, falla con un mensaje y se reintenta.
- El menú del Shell y el deployer siguen leyendo el registry local (pendiente llevarlos a GitHub).
