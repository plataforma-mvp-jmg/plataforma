# Crea (o rota) el usuario "latido" en el Postgres de los pilotos y guarda su URL como secret
# LATIDO_DB_URL en el repo plataforma. No imprime credenciales. Solo ASCII (PowerShell 5.1).
# El usuario solo puede conectarse: SELECT 1 para que Supabase (plan gratuito) no pause el proyecto.
$ErrorActionPreference = 'Stop'
$admin = (Select-String -Path 'C:\dev\plataforma\infra\local\deployer.env' -Pattern '^DB_ADMIN_URL=(.+)$').Matches[0].Groups[1].Value.Trim()
$u = [Uri]$admin
$ref = ($u.UserInfo.Split(':')[0] -split '\.', 2)[1]
if (-not $ref) { throw 'no se encontro la referencia del proyecto en DB_ADMIN_URL' }

$bytes = New-Object byte[] 24
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$pw = ([Convert]::ToBase64String($bytes) -replace '[^A-Za-z0-9]', '').Substring(0, 28)

$sql = @"
\set ON_ERROR_STOP on
-- Crea el rol solo si no existe (sin errores en la re-ejecucion); la clave la pone el ALTER.
SELECT 'CREATE ROLE latido LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'latido')
\gexec
-- Sin NOSUPERUSER/NOCREATEDB/NOCREATEROLE: un rol nuevo ya nace sin esos permisos, y desde Postgres 16
-- solo un superusuario puede tocar el atributo SUPERUSER (aun para quitarlo).
ALTER ROLE latido WITH LOGIN NOINHERIT PASSWORD :'pw' CONNECTION LIMIT 2;
SELECT rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = 'latido';
ALTER ROLE latido SET statement_timeout = '5s';
SELECT 'rol latido listo' AS estado;
"@
$ErrorActionPreference = 'Continue'  # stderr nativo no debe abortar; se valida con LASTEXITCODE
$sql | docker run --rm -i -e "ADMIN_URL=$admin" -e "PW=$pw" postgres:17-alpine sh -c 'psql "$ADMIN_URL" -q -t -v pw="$PW"' 2>&1 | Where-Object { $_ -notmatch 'already exists' }
if ($LASTEXITCODE -ne 0) { throw 'no se pudo crear o actualizar el rol' }
$ErrorActionPreference = 'Stop'

$url = "postgresql://latido.${ref}:${pw}@$($u.Host):$($u.Port)/postgres?sslmode=require"
$url | gh secret set LATIDO_DB_URL -R plataforma-mvp-jmg/plataforma
if ($LASTEXITCODE -ne 0) { throw 'no se pudo guardar el secret' }
'secret LATIDO_DB_URL guardado en plataforma'

$r = docker run --rm -e "URL=$url" postgres:17-alpine sh -c 'psql "$URL" -q -t -c "select 1"' 2>&1
"prueba con el usuario latido: $(($r -join ' ').Trim())"
