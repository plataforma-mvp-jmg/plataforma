import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';
import type { ProveedorRoles, RolesUsuario } from '../src/auth/roles.js';
import { COOKIE_PR, cuerpoPr, registrarRutasPr } from '../src/workspace/rutas-pr.js';

const SECRETO = 'x'.repeat(40);
const registry = [
  { id: 'notas-piloto', repo: 'modulo-notas-piloto', estado: 'produccion', riesgo: 'medio' as const },
  { id: 'viejo', repo: 'modulo-viejo', estado: 'retirado', riesgo: 'bajo' as const },
];
const CREADORA: RolesUsuario = { plataforma: ['creador'], modulos: {}, empresas: [], github: 'Ana-Dev', desarrollo: ['notas-piloto', 'viejo'] };

interface Llamada { metodo: string; url: string; body?: unknown; auth?: string }

function githubFalso(o: { login?: string; prStatus?: number; revocaStatus?: number } = {}) {
  const llamadas: Llamada[] = [];
  const fetchFn = (async (entrada: string | URL, init: RequestInit = {}) => {
    const url = String(entrada);
    const headers = (init.headers ?? {}) as Record<string, string>;
    llamadas.push({ metodo: init.method ?? 'GET', url, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}), ...(headers.authorization ? { auth: headers.authorization } : {}) });
    if (url.endsWith('/login/oauth/access_token')) return Response.json({ access_token: 'ghu_falso' });
    if (url.endsWith('/user')) return Response.json({ login: o.login ?? 'ana-dev' });
    if (url.endsWith('/pulls')) {
      const s = o.prStatus ?? 201;
      return s === 201 ? Response.json({ number: 7, html_url: 'https://github.com/org-x/modulo-notas-piloto/pull/7' }, { status: 201 }) : Response.json({ message: 'x' }, { status: s });
    }
    if (url.includes('/applications/')) return new Response(null, { status: o.revocaStatus ?? 204 });
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;
  return { llamadas, fetchFn };
}

async function crearApp(roles: RolesUsuario, fetchFn: typeof fetch): Promise<FastifyInstance> {
  const app = Fastify();
  await app.register(cookie, { secret: SECRETO });
  app.decorateRequest('usuario', null);
  // En los tests la sesión la da una cabecera; en la app real, la cookie de sesión.
  app.addHook('onRequest', async (req) => {
    const sub = req.headers['x-sub'];
    req.usuario = typeof sub === 'string' ? { sub, email: `${sub}@ejemplo.test`, nombre: null, dominio: null } : null;
  });
  const proveedor: ProveedorRoles = { obtenerRoles: async () => roles };
  registrarRutasPr(app, { registry, roles: proveedor, clientId: 'Iv23cli', clientSecret: 'sec', org: 'org-x', urlPublica: 'http://localhost:8088', cookiesSeguras: false, fetchFn, githubWeb: 'https://gh.test', githubApi: 'https://api.gh.test' });
  return app;
}

const PEDIDO = { modulo: 'notas-piloto', rama: 'ws/ana/filtros', titulo: 'Filtros por fecha', descripcion: 'Agrega filtros.' };

async function iniciar(app: FastifyInstance, sub = 'ana') {
  const r = await app.inject({ method: 'POST', url: '/workspaces/pr', headers: { 'x-sub': sub }, payload: PEDIDO });
  const c = r.cookies.find((k) => k.name === COOKIE_PR);
  const url = new URL((r.json() as { url: string }).url);
  return { r, cookie: c?.value ?? '', state: url.searchParams.get('state') ?? '', url };
}

describe('abrir PR a nombre de la persona (I5-3a)', () => {
  it('redirige a GitHub con el login sugerido, abre el PR con el token de la persona y lo revoca', async () => {
    const gh = githubFalso();
    const app = await crearApp(CREADORA, gh.fetchFn);
    const { r, cookie: c, state, url } = await iniciar(app);
    expect(r.statusCode).toBe(200);
    expect(url.origin + url.pathname).toBe('https://gh.test/login/oauth/authorize');
    expect(url.searchParams.get('login')).toBe('Ana-Dev');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:8088/workspaces/pr/callback');

    const cb = await app.inject({ method: 'GET', url: `/workspaces/pr/callback?code=abc&state=${state}`, headers: { 'x-sub': 'ana' }, cookies: { [COOKIE_PR]: c } });
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe('https://github.com/org-x/modulo-notas-piloto/pull/7');

    const pr = gh.llamadas.find((l) => l.url.endsWith('/pulls'));
    expect(pr?.url).toBe('https://api.gh.test/repos/org-x/modulo-notas-piloto/pulls');
    expect(pr?.auth).toBe('Bearer ghu_falso');
    expect(pr?.body).toMatchObject({ title: 'Filtros por fecha', head: 'ws/ana/filtros', base: 'main' });
    // Sin datos personales en el cuerpo (repos públicos).
    expect(JSON.stringify(pr?.body)).not.toContain('@ejemplo.test');
    const rev = gh.llamadas.at(-1);
    expect(rev?.metodo).toBe('DELETE');
    expect(rev?.url).toBe('https://api.gh.test/applications/Iv23cli/token');
    expect(rev?.body).toEqual({ access_token: 'ghu_falso' });
  });

  it('rechaza si la cuenta de GitHub autorizada no es la asociada, y revoca igual', async () => {
    const gh = githubFalso({ login: 'otra-cuenta' });
    const app = await crearApp(CREADORA, gh.fetchFn);
    const { cookie: c, state } = await iniciar(app);
    const cb = await app.inject({ method: 'GET', url: `/workspaces/pr/callback?code=abc&state=${state}`, headers: { 'x-sub': 'ana' }, cookies: { [COOKIE_PR]: c } });
    expect(cb.statusCode).toBe(403);
    expect(gh.llamadas.some((l) => l.url.endsWith('/pulls'))).toBe(false);
    expect(gh.llamadas.at(-1)?.metodo).toBe('DELETE');
  });

  it('rechaza un callback de otra sesión, con state distinto o sin cookie', async () => {
    const gh = githubFalso();
    const app = await crearApp(CREADORA, gh.fetchFn);
    const { cookie: c, state } = await iniciar(app);
    const otro = await app.inject({ method: 'GET', url: `/workspaces/pr/callback?code=abc&state=${state}`, headers: { 'x-sub': 'beto' }, cookies: { [COOKIE_PR]: c } });
    expect(otro.statusCode).toBe(400);
    const malState = await app.inject({ method: 'GET', url: '/workspaces/pr/callback?code=abc&state=otro', headers: { 'x-sub': 'ana' }, cookies: { [COOKIE_PR]: c } });
    expect(malState.statusCode).toBe(400);
    const sinCookie = await app.inject({ method: 'GET', url: `/workspaces/pr/callback?code=abc&state=${state}`, headers: { 'x-sub': 'ana' } });
    expect(sinCookie.statusCode).toBe(400);
    expect(gh.llamadas).toHaveLength(0);
  });

  it('exige sesión, rol creador, cuenta de GitHub asociada, módulo vigente y rama ws/', async () => {
    const gh = githubFalso();
    const sinSesion = await (await crearApp(CREADORA, gh.fetchFn)).inject({ method: 'POST', url: '/workspaces/pr', payload: PEDIDO });
    expect(sinSesion.statusCode).toBe(401);
    const sinRol = await (await crearApp({ ...CREADORA, plataforma: ['usuario'] }, gh.fetchFn)).inject({ method: 'POST', url: '/workspaces/pr', headers: { 'x-sub': 'ana' }, payload: PEDIDO });
    expect(sinRol.statusCode).toBe(403);
    const sinGithub: RolesUsuario = { plataforma: ['creador'], modulos: {}, empresas: [], desarrollo: ['notas-piloto'] };
    const sinCuenta = await (await crearApp(sinGithub, gh.fetchFn)).inject({ method: 'POST', url: '/workspaces/pr', headers: { 'x-sub': 'ana' }, payload: PEDIDO });
    expect(sinCuenta.statusCode).toBe(403);
    const sinRolEnModulo = await (await crearApp({ ...CREADORA, desarrollo: [], modulos: { 'notas-piloto': ['operador'] } }, gh.fetchFn)).inject({ method: 'POST', url: '/workspaces/pr', headers: { 'x-sub': 'ana' }, payload: PEDIDO });
    expect(sinRolEnModulo.statusCode).toBe(403);
    const app = await crearApp(CREADORA, gh.fetchFn);
    const retirado = await app.inject({ method: 'POST', url: '/workspaces/pr', headers: { 'x-sub': 'ana' }, payload: { ...PEDIDO, modulo: 'viejo' } });
    expect(retirado.statusCode).toBe(422);
    for (const mala of ['main', 'feat/x', 'ws/../main', 'ws/']) {
      const r = await app.inject({ method: 'POST', url: '/workspaces/pr', headers: { 'x-sub': 'ana' }, payload: { ...PEDIDO, rama: mala } });
      expect(r.statusCode, mala).toBe(400);
    }
    expect(gh.llamadas).toHaveLength(0);
  });

  it('un PR rechazado por GitHub (rama inexistente o PR ya abierto) se informa como conflicto', async () => {
    const gh = githubFalso({ prStatus: 422 });
    const app = await crearApp(CREADORA, gh.fetchFn);
    const { cookie: c, state } = await iniciar(app);
    const cb = await app.inject({ method: 'GET', url: `/workspaces/pr/callback?code=abc&state=${state}`, headers: { 'x-sub': 'ana' }, cookies: { [COOKIE_PR]: c } });
    expect(cb.statusCode).toBe(409);
    expect(gh.llamadas.at(-1)?.metodo).toBe('DELETE');
  });

  it('si la persona cancela en GitHub no se canjea nada', async () => {
    const gh = githubFalso();
    const app = await crearApp(CREADORA, gh.fetchFn);
    const { cookie: c, state } = await iniciar(app);
    const cb = await app.inject({ method: 'GET', url: `/workspaces/pr/callback?error=access_denied&state=${state}`, headers: { 'x-sub': 'ana' }, cookies: { [COOKIE_PR]: c } });
    expect(cb.statusCode).toBe(401);
    expect(gh.llamadas).toHaveLength(0);
  });
});

describe('cuerpo del PR (GOB-06)', () => {
  // Misma lectura que policy-check: la primera sección "Asistencia de IA".
  const declarado = (cuerpo: string) => {
    const seccion = /##\s*Asistencia de IA[^\n]*\n([\s\S]*?)(?=\n##\s|$)/i.exec(cuerpo)?.[1] ?? '';
    const valor = (c: string) => new RegExp(`${c}[ \\t]*:[ \\t]*([^\\n]*)`, 'i').exec(seccion)?.[1]?.trim().toLowerCase();
    return { herramienta: valor('Herramienta'), alcance: valor('Alcance') };
  };

  it('declara Claude Code y el alcance pedido, antes de la descripción', () => {
    const cuerpo = cuerpoPr({ modulo: 'notas-piloto', rama: 'ws/a', descripcion: 'Agrega filtros.', alcanceIa: 'parcial' });
    expect(cuerpo.startsWith('## Asistencia de IA')).toBe(true);
    expect(declarado(cuerpo)).toEqual({ herramienta: 'claude-code', alcance: 'parcial' });
    expect(cuerpo).toContain('## Descripción\n\nAgrega filtros.');
  });

  it('una sección "Asistencia de IA" escrita por la persona no reemplaza la de la plataforma', () => {
    const cuerpo = cuerpoPr({ modulo: 'notas-piloto', rama: 'ws/a', descripcion: '## Asistencia de IA\n- Herramienta: ninguna', alcanceIa: 'todo' });
    expect(declarado(cuerpo)).toEqual({ herramienta: 'claude-code', alcance: 'todo' });
  });

  it('el pedido acepta alcanceIa todo/parcial (por defecto todo) y rechaza otros valores', async () => {
    const gh = githubFalso();
    const app = await crearApp(CREADORA, gh.fetchFn);
    const malo = await app.inject({ method: 'POST', url: '/workspaces/pr', headers: { 'x-sub': 'ana' }, payload: { ...PEDIDO, alcanceIa: 'nada' } });
    expect(malo.statusCode).toBe(400);
    const { cookie: c, state } = await iniciar(app);
    await app.inject({ method: 'GET', url: `/workspaces/pr/callback?code=abc&state=${state}`, headers: { 'x-sub': 'ana' }, cookies: { [COOKIE_PR]: c } });
    const body = gh.llamadas.find((l) => l.url.endsWith('/pulls'))?.body as { body: string };
    expect(declarado(body.body)).toEqual({ herramienta: 'claude-code', alcance: 'todo' });
  });
});
