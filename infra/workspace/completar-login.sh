#!/bin/sh
# Completa el login de Claude Code dentro del workspace (hallazgo 6 de I5).
# Claude Code espera el regreso del login en un puerto del contenedor (http://localhost:<puerto>/callback),
# que el navegador de la PC no alcanza. Uso, en una segunda terminal del editor:
#   completar-login "http://localhost:46037/callback?code=...&state=..."
# Solo acepta direcciones de localhost: no sirve para pedir otra cosa.
case "$1" in
  http://localhost:[0-9]*/callback\?*) ;;
  *) echo 'Uso: completar-login "<la dirección http://localhost:.../callback?... que quedó en el navegador>"'; exit 2 ;;
esac
node -e '
fetch(process.argv[1], { redirect: "manual" })
  .then((r) => console.log(r.status < 400 ? "Listo: volvé a la terminal de Claude Code." : "No funcionó (HTTP " + r.status + "). Probá /login de nuevo."))
  .catch(() => { console.log("Claude Code no está esperando el login. Probá /login de nuevo."); process.exit(1); });
' "$1"
