# ADR 0031 — Claude Enterprise en el editor de los workspaces

- Estado: aceptado (decisión del responsable, 2026-12-07)
- Fecha: 2026-12-07
- Relacionados: ADR 0019 (imagen del workspace), ADR 0022 (red), ADR 0023 (gestor)
- Guía operativa: `docs/enterprise/consola-claude.md`

## Contexto

Las personas van a entrar a Claude Code del editor con cuentas de **Claude Enterprise**. Con esas cuentas,
Claude Code baja la configuración que el admin carga en la consola de claude.ai (*server-managed settings*).
Por defecto, si esa configuración trae cualquier clave de política, Claude Code **ignora** el
`managed-settings.json` de la imagen (permisos, hooks, rutas bloqueadas): los controles del editor
desaparecerían sin aviso. Además, hoy cualquiera podría iniciar sesión con una cuenta personal.

## Decisión

1. **Consola de claude.ai (fuente más alta)**, una configuración por grupo con
   `"managedSourcesBehavior": "merge"`: las dos fuentes se combinan. Listas (permisos, hooks) se suman;
   los candados toman el valor más estricto; `availableModels` y `fallbackModel` se toman enteros de la
   consola. Requiere Claude Code ≥ 2.1.242 (la imagen usa 2.1.332).
2. **Modelos por grupo** (decisión del responsable): Sistemas usa Opus, Sonnet y Haiku; creadores y el
   resto, Sonnet y Haiku. Modelo por defecto Sonnet y tope de esfuerzo `high`.
3. **Imagen del workspace** (red de seguridad si la consola no responde o todavía no está cargada):
   `forceLoginMethod: "claudeai"`, `model: "sonnet"` y `availableModels: ["sonnet", "haiku"]`.
4. **Solo cuentas de la organización**: `forceLoginOrgUUID` se fija en la imagen al construirla
   (`infra/workspace/construir.ps1` toma `CLAUDE_ORG_UUID` de `infra/local/.env`). Las claves de login se
   leen del archivo de la máquina antes que de la consola, así que tiene que estar en la imagen. El ID no
   es secreto, pero no va al repo público (P7); sin él (CI) la imagen no restringe la organización.

## Consecuencias

- `merge` también aplica a las PCs de quienes usen Claude Code fuera de la plataforma: ahí no hay
  archivo local que combinar, así que no cambia nada.
- Los límites de gasto por grupo y por persona se configuran en la consola (Uso), no en settings.
- Si la consola carga una configuración sin `managedSourcesBehavior: "merge"`, vuelve el riesgo del
  contexto. La guía operativa lo marca como obligatorio.
