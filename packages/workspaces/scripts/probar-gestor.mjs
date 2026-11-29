// Prueba real del gestor (ADR 0023) con Docker, la red de ADR 0022 y la App del workspace.
// Uso (desde la raíz, con `pnpm build`, levantar-red.ps1 y la imagen plat-workspace:local):
//   $env:WORKSPACE_APP_KEY_PATH="C:\Users\PC\.plataforma\workspace.pem"
//   node packages/workspaces/scripts/probar-gestor.mjs tareas-piloto jmgarciarivoiro-tita
// Crea el workspace, empuja un commit de prueba con git (credencial = token del gestor) y limpia todo.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cargarRegistryTolerante, PERMISOS_TOKEN_WORKSPACE } from '@plataforma/contracts';
import { crearEmisorTokensRepo } from '@plataforma/github';
import { dockerCli, GestorWorkspaces, nombreWorkspace, ramaWorkspace } from '../dist/index.js';

const [modulo = 'tareas-piloto', github = 'jmgarciarivoiro-tita'] = process.argv.slice(2);
const ORG = 'plataforma-mvp-jmg';
const SUB = 'prueba-gestor';
const emitir = crearEmisorTokensRepo({
  clientId: 'Iv23lilaGJQnZTYogPvb',
  clavePrivada: readFileSync(process.env.WORKSPACE_APP_KEY_PATH ?? 'C:/Users/PC/.plataforma/workspace.pem', 'utf8'),
  org: ORG,
  permisos: PERMISOS_TOKEN_WORKSPACE,
});
const dirRegistry = fileURLToPath(new URL('../../../registry', import.meta.url));
const gestor = new GestorWorkspaces({
  docker: dockerCli(),
  registry: () => cargarRegistryTolerante(dirRegistry).modulos,
  emitirToken: emitir,
  org: ORG,
  imagen: 'plat-workspace:local',
});

let fallas = 0;
const comprobar = (nombre, ok, detalle = '') => {
  process.stdout.write(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${detalle ? ` (${detalle})` : ''}\n`);
  if (!ok) fallas++;
};
const nombre = nombreWorkspace(SUB, modulo);
const rama = `${ramaWorkspace(github)}-prueba-${Date.now()}`;
const enWs = (args) =>
  execFileSync('docker', ['exec', '-u', 'coder', '-w', '/home/coder/proyecto', nombre, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
let repo;

try {
  const ws = await gestor.asegurar({ sub: SUB, github, modulo });
  repo = ws.repo;
  comprobar('workspace creado y corriendo', ws.corriendo, ws.nombre);
  comprobar('repo clonado', enWs(['git', 'remote', 'get-url', 'origin']).endsWith(`${ORG}/${repo}.git`));
  comprobar('rama de trabajo', enWs(['git', 'branch', '--show-current']) === ramaWorkspace(github));
  comprobar('autor de commits = la persona', enWs(['git', 'config', 'user.email']) === `${github}@users.noreply.github.com`);
  comprobar('token presente solo para coder', enWs(['stat', '-c', '%U %a', '/run/plataforma/gh-token']) === 'coder 600');

  // Push real con la credencial del gestor (git -> helper -> token -> proxy -> github.com).
  enWs(['git', 'switch', '--quiet', '-c', rama]);
  enWs(['sh', '-c', 'mkdir -p docs && echo "# prueba del gestor" > docs/prueba-gestor.md && git add docs/prueba-gestor.md && git commit --quiet -m "docs: prueba del gestor de workspaces (se borra)"']);
  try {
    enWs(['git', 'push', '--quiet', 'origin', rama]);
    comprobar('git push con el token del gestor', true, rama);
  } catch (e) {
    comprobar('git push con el token del gestor', false, String(e.stderr ?? e.message).split('\n')[0]);
  }
  try {
    enWs(['git', 'push', '--quiet', 'origin', `${rama}:main`]);
    comprobar('push directo a main rechazado', false, 'GitHub lo aceptó');
  } catch {
    comprobar('push directo a main rechazado', true);
  }

  const r = await gestor.renovarTokens();
  comprobar('renovación de tokens', r.renovados.includes(nombre) && r.fallidos.length === 0, `${r.renovados.length} renovado(s)`);
  await gestor.detener(SUB, modulo);
  comprobar('detener', (await gestor.estado(SUB, modulo))?.corriendo === false);
} catch (e) {
  comprobar('flujo completo', false, e.message);
} finally {
  if (repo) {
    const { token } = await emitir(repo);
    const res = await fetch(`https://api.github.com/repos/${ORG}/${repo}/git/refs/heads/${rama}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
    });
    comprobar('limpieza: rama remota borrada', res.status === 204 || res.status === 422, `HTTP ${res.status}`);
  }
  execFileSync('docker', ['rm', '-f', nombre], { stdio: 'ignore' });
  execFileSync('docker', ['volume', 'rm', '-f', `${nombre}-codigo`], { stdio: 'ignore' });
  process.stdout.write(fallas === 0 ? '\nGestor: todo como se esperaba.\n' : `\nGestor: ${fallas} comprobación(es) fallaron.\n`);
  process.exitCode = fallas === 0 ? 0 : 1;
}
