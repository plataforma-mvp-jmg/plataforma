# Prueba de la red de workspaces (ADR 0022) con la imagen real del workspace. Requiere levantar-red.ps1.
#  - Salida: prueba-salida.mjs corre DENTRO del contenedor (fetch de Node y git, como el agente).
#  - Entrada: curl.exe desde la PC contra 127.0.0.1:8090, con y sin el secreto.
# Continue: docker escribe en stderr cosas esperables; los errores se miran por $LASTEXITCODE.
$ErrorActionPreference = 'Continue'
$raiz = Resolve-Path "$PSScriptRoot\..\..\.."
$secreto = (Select-String -Path (Join-Path $raiz 'infra\local\.env') -Pattern '^WORKSPACE_ENTRADA_SECRETO=(.+)$').Matches[0].Groups[1].Value.Trim()
$img = 'plat-workspace:local'
docker build -q -t $img (Join-Path $raiz 'infra\workspace') | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'no se pudo construir la imagen del workspace' }

$ws = 'ws-prueba-red'
docker rm -f $ws 2>$null | Out-Null
$prueba = (Join-Path $PSScriptRoot 'prueba-salida.mjs')
docker run -d --name $ws --network plat-ws -v "${prueba}:/tmp/prueba-salida.mjs:ro" `
  -e HTTPS_PROXY=http://plat-ws-salida:3128 -e HTTP_PROXY=http://plat-ws-salida:3128 `
  $img --auth none --bind-addr 0.0.0.0:8080 | Out-Null

$fallas = 0
function Comprobar($nombre, $ok, $detalle) {
  "{0} {1} ({2})" -f $(if ($ok) { 'OK   ' } else { 'FALLA' }), $nombre, $detalle
  if (-not $ok) { $script:fallas++ }
}

try {
  Start-Sleep 4
  $salida = docker exec $ws node /tmp/prueba-salida.mjs 2>$null
  $salida | Where-Object { $_ -notmatch '^SALIDA_FALLAS=' }
  $linea = $salida | Where-Object { $_ -match '^SALIDA_FALLAS=(\d+)$' } | Select-Object -Last 1
  if ($linea -match '=(\d+)$') { $fallas += [int]$Matches[1] } else { Comprobar 'la prueba de salida terminó' $false 'sin resultado' }

  $con = curl.exe -s -o NUL -w '%{http_code}' -m 10 -H "X-Plataforma-Entrada: $secreto" "http://127.0.0.1:8090/w/$ws/healthz"
  Comprobar 'entrada con secreto llega a code-server' ($con -eq '200') "HTTP $con"
  $sin = curl.exe -s -o NUL -w '%{http_code}' -m 10 "http://127.0.0.1:8090/w/$ws/healthz"
  Comprobar 'entrada sin secreto rechaza' ($sin -eq '403') "HTTP $sin"
  $mal = curl.exe -s -o NUL -w '%{http_code}' -m 10 -H 'X-Plataforma-Entrada: otro' "http://127.0.0.1:8090/w/$ws/healthz"
  Comprobar 'entrada con secreto equivocado rechaza' ($mal -eq '403') "HTTP $mal"
  $otro = curl.exe -s -o NUL -w '%{http_code}' -m 10 -H "X-Plataforma-Entrada: $secreto" 'http://127.0.0.1:8090/w/plat-ws-salida/'
  Comprobar 'entrada solo reenvía a contenedores ws-*' ($otro -eq '404') "HTTP $otro"
} finally {
  docker rm -f $ws 2>$null | Out-Null
}
if ($fallas -eq 0) { "`nRed de workspaces: todo como se esperaba." } else { "`nRed de workspaces: $fallas comprobación(es) fallaron."; exit 1 }
