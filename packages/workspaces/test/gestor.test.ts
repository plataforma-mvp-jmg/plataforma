import { describe, expect, it } from 'vitest';
import { ErrorWorkspace, GestorWorkspaces, hashPersona, nombreWorkspace, type Docker } from '../src/index.js';

const registry = [
  { id: 'notas-piloto', repo: 'modulo-notas-piloto', estado: 'produccion', riesgo: 'medio' as const },
  { id: 'viejo', repo: 'modulo-viejo', estado: 'retirado', riesgo: 'bajo' as const },
];

interface Llamada { args: string[]; entrada?: string }

/** Docker simulado: guarda contenedores en memoria y registra cada llamada. */
function dockerFalso(o: { falla?: (args: string[]) => boolean } = {}) {
  const contenedores = new Map<string, { corriendo: boolean; repo: string }>();
  const llamadas: Llamada[] = [];
  const docker: Docker = {
    ejecutar: async (args, entrada) => {
      const a = [...args];
      llamadas.push({ args: a, ...(entrada !== undefined ? { entrada } : {}) });
      if (o.falla?.(a)) return { codigo: 1, salida: '', error: 'falla simulada' };
      const [cmd] = a;
      if (cmd === 'container') {
        const c = contenedores.get(a.at(-1) ?? '');
        return c ? { codigo: 0, salida: `${c.corriendo}\t${c.repo}`, error: '' } : { codigo: 1, salida: '', error: 'No such container' };
      }
      if (cmd === 'run') {
        const nombre = a[a.indexOf('--name') + 1] ?? '';
        const repo = (a.find((x) => x.startsWith('plataforma.repo=')) ?? '').split('=')[1] ?? '';
        contenedores.set(nombre, { corriendo: true, repo });
        return { codigo: 0, salida: 'id', error: '' };
      }
      if (cmd === 'start') { const c = contenedores.get(a[1] ?? ''); if (c) c.corriendo = true; return { codigo: 0, salida: '', error: '' }; }
      if (cmd === 'stop') { const c = contenedores.get(a.at(-1) ?? ''); if (c) c.corriendo = false; return { codigo: 0, salida: '', error: '' }; }
      if (cmd === 'ps') {
        const salida = [...contenedores].filter(([, c]) => c.corriendo).map(([n, c]) => `${n}\t${c.repo}`).join('\n');
        return { codigo: 0, salida, error: '' };
      }
      // exec: "test -d .git" falla (repo vacío); "rev-parse" falla (rama inexistente); el resto anda.
      if (a.includes('test') || a.includes('rev-parse')) return { codigo: 1, salida: '', error: '' };
      return { codigo: 0, salida: '', error: '' };
    },
  };
  return { docker, contenedores, llamadas };
}

const tokens: string[] = [];
const emitirToken = async (repo: string) => {
  tokens.push(repo);
  return { token: `ghs_${repo}_${tokens.length}`, vence: new Date(Date.now() + 3_600_000), repo };
};

const crear = (docker: Docker, extra: Partial<ConstructorParameters<typeof GestorWorkspaces>[0]> = {}) =>
  new GestorWorkspaces({ docker, registry: () => registry, emitirToken, org: 'org-x', imagen: 'plat-workspace:local', ...extra });

const PEDIDO = { sub: 'google-123', github: 'Ana-Dev', modulo: 'notas-piloto' };

describe('gestor de workspaces (ADR 0023)', () => {
  it('nombre estable, sin exponer el sub y con el formato que acepta la entrada', () => {
    const n = nombreWorkspace('google-123', 'notas-piloto');
    expect(n).toBe(`ws-notas-piloto-${hashPersona('google-123')}`);
    expect(n).toMatch(/^ws-[a-z0-9-]{1,60}$/);
    expect(n).not.toContain('google');
  });

  it('crea el contenedor endurecido en la red interna, entrega el token por stdin y prepara el repo', async () => {
    const f = dockerFalso();
    const ws = await crear(f.docker).asegurar(PEDIDO);
    expect(ws).toMatchObject({ modulo: 'notas-piloto', repo: 'modulo-notas-piloto', corriendo: true });

    const run = f.llamadas.find((l) => l.args[0] === 'run')?.args ?? [];
    for (const esperado of ['--network', 'plat-ws', '--cap-drop', 'ALL', 'no-new-privileges', '--auth', 'none', 'plat-workspace:local']) expect(run).toContain(esperado);
    expect(run).toContain('/run/plataforma:uid=1000,gid=1000,mode=0700');
    expect(run.join(' ')).toContain(`ws-claude-${hashPersona('google-123')}:/home/coder/.claude`);
    // El token nunca va en los argumentos.
    expect(f.llamadas.some((l) => l.args.join(' ').includes('ghs_'))).toBe(false);
    const entrega = f.llamadas.find((l) => l.entrada?.startsWith('ghs_'));
    expect(entrega?.args).toContain('-i');
    expect(entrega?.entrada).toBe('ghs_modulo-notas-piloto_1');

    const git = f.llamadas.filter((l) => l.args.includes('git')).map((l) => l.args.slice(l.args.indexOf('git') + 1).join(' '));
    expect(git).toContain('clone --quiet https://github.com/org-x/modulo-notas-piloto.git .');
    expect(git).toContain('config user.email Ana-Dev@users.noreply.github.com');
    expect(git).toContain('switch --quiet -c ws/ana-dev');
  });

  it('es idempotente: si ya corre, solo renueva el token; si está parado, lo arranca', async () => {
    const f = dockerFalso();
    const g = crear(f.docker);
    await g.asegurar(PEDIDO);
    f.llamadas.length = 0;
    await g.asegurar(PEDIDO);
    expect(f.llamadas.map((l) => l.args[0])).toEqual(['container', 'exec']);

    await g.detener(PEDIDO.sub, PEDIDO.modulo);
    f.llamadas.length = 0;
    await g.asegurar(PEDIDO);
    expect(f.llamadas.map((l) => l.args[0])).toEqual(['container', 'start', 'exec']);
  });

  it('rechaza módulos que no admiten workspace y usuarios de GitHub inválidos', async () => {
    const f = dockerFalso();
    const g = crear(f.docker);
    await expect(g.asegurar({ ...PEDIDO, modulo: 'viejo' })).rejects.toMatchObject({ status: 422 });
    await expect(g.asegurar({ ...PEDIDO, modulo: 'no-existe' })).rejects.toBeInstanceOf(ErrorWorkspace);
    await expect(g.asegurar({ ...PEDIDO, github: '-x; rm' })).rejects.toMatchObject({ status: 422 });
    expect(f.llamadas).toHaveLength(0);
  });

  it('un workspace existente con otro repo es un conflicto (no se reutiliza)', async () => {
    const f = dockerFalso();
    f.contenedores.set(nombreWorkspace(PEDIDO.sub, PEDIDO.modulo), { corriendo: true, repo: 'plataforma' });
    await expect(crear(f.docker).asegurar(PEDIDO)).rejects.toMatchObject({ status: 409 });
  });

  it('informa errores de Docker y de GitHub sin detalles internos', async () => {
    const run = dockerFalso({ falla: (a) => a[0] === 'run' });
    await expect(crear(run.docker).asegurar(PEDIDO)).rejects.toMatchObject({ status: 502, message: 'no se pudo crear el workspace' });
    const gh = dockerFalso();
    const sinToken = crear(gh.docker, { emitirToken: async () => { throw new Error('GitHub App: POST … → 500'); } });
    await expect(sinToken.asegurar(PEDIDO)).rejects.toMatchObject({ status: 502, message: 'GitHub no emitió el token del workspace' });
  });

  it('renueva el token de los que corren y sigue aunque uno falle', async () => {
    const f = dockerFalso({ falla: (a) => a[0] === 'exec' && a.includes('ws-roto') });
    f.contenedores.set('ws-notas-piloto-aaaaaaaaaa', { corriendo: true, repo: 'modulo-notas-piloto' });
    f.contenedores.set('ws-roto', { corriendo: true, repo: 'modulo-notas-piloto' });
    f.contenedores.set('ws-parado', { corriendo: false, repo: 'modulo-notas-piloto' });
    const r = await crear(f.docker).renovarTokens();
    expect(r).toEqual({ renovados: ['ws-notas-piloto-aaaaaaaaaa'], fallidos: ['ws-roto'] });
  });

  it('estado y detener', async () => {
    const f = dockerFalso();
    const g = crear(f.docker);
    expect(await g.estado(PEDIDO.sub, PEDIDO.modulo)).toBeNull();
    await expect(g.detener(PEDIDO.sub, PEDIDO.modulo)).rejects.toMatchObject({ status: 404 });
    await g.asegurar(PEDIDO);
    await g.detener(PEDIDO.sub, PEDIDO.modulo);
    expect(await g.estado(PEDIDO.sub, PEDIDO.modulo)).toMatchObject({ corriendo: false, repo: 'modulo-notas-piloto' });
  });
});
