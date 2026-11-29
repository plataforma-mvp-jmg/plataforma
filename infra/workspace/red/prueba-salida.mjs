// Prueba de salida desde DENTRO de un workspace (ADR 0022). La corre probar-red.ps1 con docker exec.
// Usa lo que usa el agente: fetch de Node (con NODE_USE_ENV_PROXY=1, respeta HTTPS_PROXY) y git.
import { execFileSync } from 'node:child_process';

let fallas = 0;
const comprobar = (nombre, ok, detalle) => {
  process.stdout.write(`${ok ? 'OK   ' : 'FALLA'} ${nombre} (${detalle})\n`);
  if (!ok) fallas++;
};

async function pedir(url, { proxy = true } = {}) {
  // Un proceso aparte por pedido: NODE_USE_ENV_PROXY se lee al arrancar Node.
  const env = { ...process.env, NODE_USE_ENV_PROXY: proxy ? '1' : '0' };
  if (!proxy) { delete env.HTTPS_PROXY; delete env.HTTP_PROXY; }
  const codigo = `fetch(${JSON.stringify(url)}, { redirect: 'manual', signal: AbortSignal.timeout(10000) }).then(r => console.log(r.status), e => { console.log('ERR ' + (e.cause?.code ?? e.name)); })`;
  try {
    return execFileSync('node', ['-e', codigo], { env, encoding: 'utf8', timeout: 20000 }).trim();
  } catch {
    return 'ERR timeout';
  }
}

const ok = (r) => /^\d{3}$/.test(r);

for (const url of ['https://github.com', 'https://registry.npmjs.org/', 'https://api.anthropic.com/', 'https://platform.claude.com/', 'https://claude.ai/']) {
  const r = await pedir(url);
  comprobar(`sale a ${new URL(url).host}`, ok(r), r);
}
for (const url of ['https://example.com', 'https://api.github.com', 'https://raw.githubusercontent.com', 'https://pastebin.com']) {
  const r = await pedir(url);
  comprobar(`bloquea ${new URL(url).host}`, !ok(r), r);
}
{
  const r = await pedir('http://github.com');
  comprobar('bloquea HTTP sin TLS', r === '403', r);
}
{
  const r = await pedir('https://github.com', { proxy: false });
  comprobar('sin proxy no hay salida directa', !ok(r), r);
}

// git (HTTPS_PROXY del entorno): lectura pública de un repo de la org.
try {
  execFileSync('git', ['ls-remote', '--heads', 'https://github.com/plataforma-mvp-jmg/plataforma'], { encoding: 'utf8', timeout: 30000 });
  comprobar('git llega a github.com', true, 'ls-remote OK');
} catch (e) {
  comprobar('git llega a github.com', false, String(e.message).split('\n')[0]);
}
try {
  execFileSync('git', ['ls-remote', 'https://gitlab.com/gitlab-org/gitlab'], { encoding: 'utf8', timeout: 30000, stdio: 'pipe' });
  comprobar('git no llega a otro host (gitlab.com)', false, 'respondió');
} catch {
  comprobar('git no llega a otro host (gitlab.com)', true, 'rechazado');
}

process.stdout.write(`SALIDA_FALLAS=${fallas}\n`);
