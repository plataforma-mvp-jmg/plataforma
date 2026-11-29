# Red de los workspaces (ADR 0022). Idempotente: se puede correr las veces que haga falta.
#   plat-ws          red INTERNA (sin salida): workspaces + los dos proxies
#   plat-ws-externa  red normal: solo la usan los proxies para salir a internet / publicar en 127.0.0.1
#   plat-ws-salida   squid con lista blanca (HTTPS a 6 dominios)
#   plat-ws-entrada  nginx: 127.0.0.1:8090 -> code-server de cada workspace, solo con el secreto de la API
# El secreto (WORKSPACE_ENTRADA_SECRETO) vive en infra/local/.env (Git lo ignora); se genera si falta y no se muestra.
param([switch]$Reconstruir, [switch]$Bajar)
$ErrorActionPreference = 'Stop'
$raiz = Resolve-Path "$PSScriptRoot\..\..\.."
$envLocal = Join-Path $raiz 'infra\local\.env'

function Existe($tipo, $nombre) {
  # En Windows PowerShell 5.1, con Stop, el stderr de docker ("not found") cortaría el script.
  $ErrorActionPreference = 'Continue'
  docker $tipo inspect $nombre *> $null
  return $LASTEXITCODE -eq 0
}

if ($Bajar) {
  foreach ($c in 'plat-ws-entrada', 'plat-ws-salida') { if (Existe 'container' $c) { docker rm -f $c | Out-Null; "bajado $c" } }
  return
}

# Secreto de la entrada: se lee de .env o se genera (32 bytes aleatorios) y se agrega.
$linea = if (Test-Path $envLocal) { Select-String -Path $envLocal -Pattern '^WORKSPACE_ENTRADA_SECRETO=(.+)$' } else { $null }
if ($linea) { $secreto = $linea.Matches[0].Groups[1].Value.Trim() } else {
  $bytes = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secreto = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
  Add-Content -Path $envLocal -Value "`n# I5-3b - secreto entre la API y la entrada de los workspaces (ADR 0022)`nWORKSPACE_ENTRADA_SECRETO=$secreto"
  'secreto de la entrada generado en infra/local/.env'
}

if (-not (Existe 'network' 'plat-ws')) { docker network create --internal plat-ws | Out-Null; 'red plat-ws (interna) creada' }
if (-not (Existe 'network' 'plat-ws-externa')) { docker network create plat-ws-externa | Out-Null; 'red plat-ws-externa creada' }

foreach ($img in @(@{ tag = 'plat-ws-salida:local'; dir = 'salida' }, @{ tag = 'plat-ws-entrada:local'; dir = 'entrada' })) {
  if ($Reconstruir -or -not (Existe 'image' $img.tag)) {
    docker build -q -t $img.tag (Join-Path $PSScriptRoot $img.dir) | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "no se pudo construir $($img.tag)" }
    "imagen $($img.tag) construida"
  }
}

if ($Reconstruir) { foreach ($c in 'plat-ws-entrada', 'plat-ws-salida') { if (Existe 'container' $c) { docker rm -f $c | Out-Null } } }

if (-not (Existe 'container' 'plat-ws-salida')) {
  # Logs en el volumen plat-ws-salida-logs: sobreviven a reinicios (registro de auditoría de la salida).
  docker run -d --name plat-ws-salida --restart unless-stopped --network plat-ws-externa --read-only --tmpfs /var/spool/squid --tmpfs /var/run -v plat-ws-salida-logs:/var/log/squid plat-ws-salida:local | Out-Null
  docker network connect plat-ws plat-ws-salida
  'proxy de salida levantado'
}
if (-not (Existe 'container' 'plat-ws-entrada')) {
  docker run -d --name plat-ws-entrada --restart unless-stopped --network plat-ws-externa -p 127.0.0.1:8090:8080 -e "ENTRADA_SECRETO=$secreto" plat-ws-entrada:local | Out-Null
  docker network connect plat-ws plat-ws-entrada
  'proxy de entrada levantado en 127.0.0.1:8090'
}
'red de workspaces lista'
