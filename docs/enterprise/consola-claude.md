# Consola de Claude Enterprise: configuración para la plataforma (ADR 0031)

Lo hace una persona con rol **Owner** de la organización en claude.ai. Fuente: documentación oficial de
Claude Code (*server-managed settings*, *settings reference*).

## 1. Grupos

En la administración de la organización, crear (o usar del directorio) dos grupos:

| Grupo | Quiénes |
|---|---|
| `plataforma-sistemas` | Equipo de Sistemas: revisores y administradores de la plataforma |
| `plataforma-creadores` | Usuarios de negocio que desarrollan módulos en el Studio |

## 2. Configuración de Claude Code por grupo

En **Organization settings → Claude Code → Managed settings**, una configuración por grupo y una para
**Everyone else**. Ordenarlas con `plataforma-sistemas` arriba: quien está en varios grupos recibe solo la
de mayor rango.

**`plataforma-sistemas`**

```json
{
  "managedSourcesBehavior": "merge",
  "forceLoginMethod": "claudeai",
  "model": "sonnet",
  "availableModels": ["opus", "sonnet", "haiku"],
  "fallbackModel": ["sonnet", "haiku"],
  "maxEffortLevel": "high"
}
```

**`plataforma-creadores`** y **Everyone else** (la misma)

```json
{
  "managedSourcesBehavior": "merge",
  "forceLoginMethod": "claudeai",
  "model": "sonnet",
  "availableModels": ["sonnet", "haiku"],
  "fallbackModel": ["sonnet", "haiku"],
  "maxEffortLevel": "high"
}
```

> **Obligatorio:** `"managedSourcesBehavior": "merge"` en **todas** las configuraciones. Sin esa línea,
> la configuración de la consola reemplaza a la de la imagen del editor y se pierden sus controles
> (archivos bloqueados, hooks, comandos prohibidos).

No poner en la consola reglas de `permissions` ni `hooks` para el editor: esas viven en la imagen
(`infra/workspace/managed-settings.json`) y se revisan por PR.

## 3. Solo cuentas de la organización

1. Copiar el ID de la organización (UUID) desde la configuración de la organización en claude.ai.
2. Agregarlo en la PC de la plataforma, en `infra/local/.env` (no va al repo):
   `CLAUDE_ORG_UUID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`
3. Reconstruir la imagen: `.\infra\workspace\construir.ps1`, y en el Studio detener y volver a abrir los
   editores.

## 4. Límites de gasto

En **Uso** de la administración: un límite mensual para la organización y otro por persona o por grupo
para `plataforma-creadores`. La consola avisa al admin al 75 % y 90 % del límite de la organización, y a
cada persona al 75 % y 95 % del suyo.

## 5. Verificación

En un editor del Studio, después de iniciar sesión con la cuenta de la empresa:

- `/status`: en *Setting sources* tienen que figurar la configuración de la consola **y** el archivo
  administrado.
- `/model`: un creador ve solo Sonnet y Haiku; alguien de Sistemas también Opus.
- Pedirle a Claude que lea `.env`: tiene que negarse (regla de la imagen, prueba de que `merge` funciona).
