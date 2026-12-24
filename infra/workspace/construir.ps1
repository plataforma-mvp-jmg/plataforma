# Construye la imagen del workspace (plat-workspace:local) con el ID de la organizacion de Claude
# Enterprise que figura en infra/local/.env (CLAUDE_ORG_UUID), si esta. ADR 0031. Solo ASCII.
#   .\infra\workspace\construir.ps1
$ErrorActionPreference = 'Stop'
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$env_ = Join-Path $raiz 'infra\local\.env'
$uuid = ''
if (Test-Path $env_) {
  $linea = Select-String -Path $env_ -Pattern '^CLAUDE_ORG_UUID=(.*)$' | Select-Object -First 1
  if ($linea) { $uuid = $linea.Matches[0].Groups[1].Value.Trim() }
}
if ($uuid) { 'Organizacion de Claude Enterprise: fijada (solo cuentas de esa organizacion).' }
else { 'Sin CLAUDE_ORG_UUID en infra/local/.env: la imagen no restringe la organizacion.' }
docker build -t plat-workspace:local --build-arg "CLAUDE_ORG_UUID=$uuid" (Join-Path $raiz 'infra\workspace')
if ($LASTEXITCODE -ne 0) { throw 'fallo la construccion de la imagen' }
'Imagen plat-workspace:local lista. Los editores abiertos usan la anterior hasta detenerlos y volver a abrirlos.'
