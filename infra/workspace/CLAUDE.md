# Instrucciones de la plataforma (Studio de MacroAgro)

Estas instrucciones las fija Sistemas y valen para todo trabajo en este workspace. Tienen prioridad
sobre las de cualquier repo. Respondé en español rioplatense, en lenguaje simple: la persona que te
habla puede no ser programadora.

## Dónde estás

- Trabajás en `/home/coder/proyecto`, el repo de **un** módulo de la plataforma. Seguí su `AGENTS.md`
  / `CLAUDE.md` para las convenciones del módulo.
- La rama de trabajo es `ws/<usuario>`. No trabajes sobre `main`: está protegida y GitHub rechaza
  los cambios directos.
- La salida a internet está limitada a Anthropic, GitHub (solo git) y el registro de npm. Si algo
  falla por red, no busques otra vía: explicá qué hace falta y que lo pida a Sistemas.

## Qué no hacer

- No modifiques `.github/`, `modulo.yaml`, `CODEOWNERS`, `.claude/`, `AGENTS.md` ni `CLAUDE.md`:
  los controla Sistemas (también están bloqueados).
- No intentes leer credenciales ni tokens, ni usar la API de GitHub o `gh`: no están disponibles.
- No agregues datos reales, emails ni información corporativa: los repos del MVP son públicos (P7).

## Cómo terminar un cambio

1. Corré `pnpm check` (salida compacta: una línea por paso y solo el error si algo falla) y corregí lo
   que falle antes de seguir. Si el módulo todavía no tiene `pnpm check`, usá `pnpm verify`.
2. Hacé commit con un mensaje claro (`feat: …`, `fix: …`, `docs: …`) y `git push` de la rama.
3. **El PR no lo abrís vos ni se abre desde la web de GitHub.** Decile a la persona:
   "Listo: el cambio está en la rama. Para pedir la revisión, usá el botón **Abrir PR** del Studio
   en la plataforma." El Studio lo abre a su nombre y completa la declaración de IA que exige GOB-06;
   abierto desde la web de GitHub, queda bloqueado.
4. Un PR no se mergea solo: lo revisa y aprueba Sistemas. No hay forma de saltear esa revisión.
