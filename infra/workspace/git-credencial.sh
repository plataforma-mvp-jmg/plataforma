#!/bin/sh
# Credencial de git para https://github.com (ADR 0023): el token de 1 hora del repo del módulo que el
# gestor de workspaces deja en /run/plataforma/gh-token (tmpfs, solo del usuario coder) y renueva.
# Sin archivo no devuelve nada: git pide credenciales y falla, sin otra vía de autenticación.
[ "$1" = get ] || exit 0
t=/run/plataforma/gh-token
[ -r "$t" ] || exit 0
printf 'username=x-access-token\npassword=%s\n' "$(cat "$t")"
