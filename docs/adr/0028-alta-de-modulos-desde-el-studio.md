# ADR 0028 — Alta de módulos desde el Studio

- Estado: aceptado (decisión del responsable, 2026-12-06)
- Fecha: 2026-12-06
- Relacionados: ADR 0008 (aprovisionamiento), ADR 0021 (PR a nombre de la persona), ADR 0024 (Studio)

## Contexto

Hasta ahora el alta de un módulo era un PR que agrega `registry/<id>.yaml`, preparado por Sistemas.
Un usuario de negocio no podía arrancar un desarrollo sin pedírselo a alguien.

## Decisión

- **Botón "Nuevo módulo" en el Studio** (rol `creador`). El formulario pide nombre, identificador,
  objetivo, área, sección del menú, empresas, Product Owner (usuario de GitHub), clasificación de los
  datos, datos personales, SOX con su justificación, riesgo y criticidad. El riesgo no puede quedar por
  debajo del mínimo que exigen los datos (mismas reglas que el registry).
- **`POST /studio/altas`** arma la entrada del registry y la valida con `esquemaModulo` (el mismo de la
  CI). Fija: `repo: modulo-<id>`, `estado: propuesto`, la plantilla homologada vigente (la versión más
  nueva que ya usa algún módulo), `agente.habilitado: false`, y **responsable técnico = la cuenta de
  GitHub asociada a quien lo pide** (de los roles, no del formulario).
- **Lo abre la App del workspace, no la persona** (a diferencia del ADR 0021): los creadores no tienen
  escritura en `plataforma`. Token acotado al repo `plataforma` con `contents` y `pull_requests`; crea
  la rama `alta/<id>`, el archivo y el PR. Quién lo pidió queda en el cuerpo, escrito por la plataforma.
  `main` sigue protegida por el ruleset; la App no la puede tocar.
- **GOB-06**: el cuerpo declara `Herramienta: ninguna` (es un formulario, no hay IA).
- **Sin duplicados**: se rechaza si el id ya está en el registry local, en `main` de GitHub, o si ya
  hay una rama `alta/<id>`. Si GitHub falla después de crear la rama, se borra.
- Sistemas revisa el PR (CODEOWNERS de `/registry/`) con el criterio de siempre: riesgo, datos y que no
  exista ya un módulo que resuelva lo mismo. Al mergear, el aprovisionador crea el repo.

## Pendiente

- Asignar el rol de la persona en el módulo nuevo sigue siendo manual (`roles.local.yaml`); en Fase 1.5
  sale del directorio corporativo.
- Detección automática de módulos parecidos (hoy la hace quien revisa).
