import { ErrorGitHub, type ClienteGitHub, type Metodo } from '@plataforma/github';
import Fastify, { type FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';
import type { ProveedorRoles, RolesUsuario } from '../src/auth/roles.js';
import { cuerpoPr, registrarRutasPr } from '../src/workspace/rutas-pr.js';

const registry = [
  { id: 'notas-piloto', repo: 'modulo-notas-piloto', estado: 'produccion', riesgo: 'medio' as const },
  { id: 'viejo', repo: 'modulo-viejo', estado: 'retirado', riesgo: 'bajo' as const },
];
// ADR 0034: una Champion sin cuenta de GitHub, con su identificador interno.
const CHAMPION: RolesUsuario = { plataforma: ['creador'], modulos: {}, empresas: [], alias: 'ana-perez', desarrollo: ['notas-piloto', 'viejo'] };

function ghFalso(o: { sinRama?: boolean; prStatus?: number; htmlUrl?: string } = {}) {
  const llamadas: { repo: string; metodo: Metodo; ruta: string; cuerpo?: unknown }[] = [];
  const crear =
    (repo: string): ClienteGitHub => ({
      async pedir<T>(metodo: Metodo, ruta: string, cuerpo?: unknown) {
        llamadas.push({ repo, metodo, ruta, cuerpo });
        if (o.prStatus && o.prStatus !== 201) throw new ErrorGitHub(o.prStatus, metodo, ruta, 'x');
        return { number: 7, html_url: o.htmlUrl ?? 'https://github.com/org-x/modulo-notas-piloto/pull/7' } as T;
      },
      async buscar<T>(ruta: string) {
        llamadas.push({ repo, metodo: 'GET', ruta });
        return (o.sinRama ? null : { ref: 'refs/heads/x' }) as T | null;
      },
    });
  return { llamadas, crear };
}

async function crearApp(roles: RolesUsuario, gh = ghFalso()): Promise<FastifyInstance> {
  const app = Fastify();
  app.decorateRequest('usuario', null);
  // En los tests la sesión la da una cabecera; en la app real, la cookie de sesión.
  app.addHook('onRequest', async (req) => {
    const sub = req.headers['x-sub'];
    req.usuario = typeof sub === 'string' ? { sub, email: `${sub}@ejemplo.test`, nombre: null, dominio: null } : null;
  });
  const proveedor: ProveedorRoles = { obtenerRoles: async () => roles };
  registrarRutasPr(app, { registry, roles: proveedor, org: 'org-x', gh: gh.crear });
  return app;
}

const PEDIDO = { modulo: 'notas-piloto', rama: 'ws/ana-perez', titulo: 'Filtros por fecha', descripcion: 'Agrega filtros.' };
const pedir = (app: FastifyInstance, payload: object = PEDIDO, sub = 'ana') =>
  app.inject({ method: 'POST', url: '/workspaces/pr', headers: { 'x-sub': sub }, payload });

describe('PR abierto por la plataforma (ADR 0034)', () => {
  it('la App abre el PR en el repo del módulo y devuelve su dirección; el cuerpo dice quién lo pidió', async () => {
    const gh = ghFalso();
    const r = await pedir(await crearApp(CHAMPION, gh));
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ url: 'https://github.com/org-x/modulo-notas-piloto/pull/7', numero: 7 });
    expect(gh.llamadas.map((l) => `${l.repo} ${l.metodo} ${l.ruta}`)).toEqual([
      'modulo-notas-piloto GET /repos/org-x/modulo-notas-piloto/git/ref/heads/ws/ana-perez',
      'modulo-notas-piloto POST /repos/org-x/modulo-notas-piloto/pulls',
    ]);
    const cuerpo = gh.llamadas[1]?.cuerpo as { title: string; head: string; base: string; body: string };
    expect(cuerpo).toMatchObject({ title: 'Filtros por fecha', head: 'ws/ana-perez', base: 'main' });
    expect(cuerpo.body).toContain('Pedido por: `ana-perez`');
    // Sin datos personales: el email de la sesión no va al repo público.
    expect(cuerpo.body).not.toContain('@');
  });

  it('quien tiene cuenta de GitHub y no alias figura con su cuenta', async () => {
    const gh = ghFalso();
    const conGithub: RolesUsuario = { plataforma: ['creador'], modulos: {}, empresas: [], github: 'Ana-Dev', desarrollo: ['notas-piloto'] };
    const r = await pedir(await crearApp(conGithub, gh), { ...PEDIDO, rama: 'ws/ana-dev' });
    expect(r.statusCode).toBe(201);
    expect((gh.llamadas[1]?.cuerpo as { body: string }).body).toContain('Pedido por: `ana-dev`');
  });

  it('exige sesión, rol creador, identificador y acceso al código del módulo', async () => {
    const app = await crearApp(CHAMPION);
    expect((await app.inject({ method: 'POST', url: '/workspaces/pr', payload: PEDIDO })).statusCode).toBe(401);
    expect((await pedir(await crearApp({ ...CHAMPION, plataforma: ['usuario'] }))).statusCode).toBe(403);
    const sinIdentificador: RolesUsuario = { plataforma: ['creador'], modulos: {}, empresas: [], desarrollo: ['notas-piloto'] };
    expect((await pedir(await crearApp(sinIdentificador))).json()).toMatchObject({ title: expect.stringMatching(/identificador/) });
    // Un rol de uso no da acceso al código (ADR 0033).
    const soloUso: RolesUsuario = { ...CHAMPION, desarrollo: [], modulos: { 'notas-piloto': ['operador'] } };
    expect((await pedir(await crearApp(soloUso))).statusCode).toBe(403);
  });

  it('solo la rama de trabajo de la persona: no puede pedir un PR desde la rama de otro', async () => {
    const r = await pedir(await crearApp(CHAMPION), { ...PEDIDO, rama: 'ws/otra-persona' });
    expect(r.statusCode).toBe(403);
    expect(r.json()).toMatchObject({ title: expect.stringContaining('ws/ana-perez') });
  });

  it('valida el pedido y el módulo', async () => {
    const app = await crearApp(CHAMPION);
    expect((await pedir(app, { ...PEDIDO, rama: 'main' })).statusCode).toBe(400);
    expect((await pedir(app, { ...PEDIDO, titulo: 'x' })).statusCode).toBe(400);
    expect((await pedir(app, { ...PEDIDO, extra: 1 })).statusCode).toBe(400);
    expect((await pedir(app, { ...PEDIDO, modulo: 'viejo' })).statusCode).toBe(422);
  });

  it('sin cambios subidos, sin PR: avisa qué hacer', async () => {
    const gh = ghFalso({ sinRama: true });
    const r = await pedir(await crearApp(CHAMPION, gh));
    expect(r.statusCode).toBe(409);
    expect(gh.llamadas.some((l) => l.metodo === 'POST')).toBe(false);
  });

  it('PR ya abierto o sin cambios → 409; otra falla de GitHub → 502; respuesta rara → 502', async () => {
    expect((await pedir(await crearApp(CHAMPION, ghFalso({ prStatus: 422 })))).statusCode).toBe(409);
    expect((await pedir(await crearApp(CHAMPION, ghFalso({ prStatus: 500 })))).statusCode).toBe(502);
    expect((await pedir(await crearApp(CHAMPION, ghFalso({ htmlUrl: 'https://otro.test/pull/7' })))).statusCode).toBe(502);
  });
});

describe('cuerpoPr', () => {
  it('la declaración de IA va primero y no la puede reemplazar la descripción', () => {
    const b = cuerpoPr({ modulo: 'm', rama: 'ws/a', descripcion: '## Asistencia de IA\n\n- Herramienta: ninguna', alcanceIa: 'parcial', autor: 'a' });
    expect(b.indexOf('- Herramienta: claude-code')).toBeLessThan(b.indexOf('- Herramienta: ninguna'));
    expect(b.startsWith('## Asistencia de IA\n\n- Herramienta: claude-code\n- Alcance: parcial')).toBe(true);
  });

  it('sin descripción, no agrega la sección', () => {
    expect(cuerpoPr({ modulo: 'm', rama: 'ws/a', descripcion: '  ', alcanceIa: 'todo', autor: 'a' })).not.toContain('## Descripción');
  });
});
