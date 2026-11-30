import { createServer, request as pedirHttp, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import cookie from '@fastify/cookie';
import { hashPersona, nombreWorkspace, type EstadoWorkspace, type PedidoWorkspace } from '@plataforma/workspaces';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { COOKIE_SESION } from '../src/auth/rutas.js';
import type { ProveedorRoles, RolesUsuario } from '../src/auth/roles.js';
import { AlmacenSesionesMemoria } from '../src/auth/sesiones.js';
import { registrarStudio, type GestorStudio } from '../src/workspace/rutas-studio.js';

const SECRETO_COOKIE = 'c'.repeat(40);
const SECRETO_ENTRADA = 'e'.repeat(40);
const CREADORA: RolesUsuario = { plataforma: ['creador'], modulos: { 'notas-piloto': ['operador'], 'sin-ws': ['operador'] }, empresas: [], github: 'Ana-Dev' };
const REGISTRY = [
  { id: 'notas-piloto', nombre: 'Notas', repo: 'modulo-notas-piloto', estado: 'produccion', riesgo: 'medio' as const },
  { id: 'sin-ws', nombre: 'Sin workspace', repo: 'modulo-sin-ws', estado: 'en_desarrollo', riesgo: 'bajo' as const },
  { id: 'ajeno', nombre: 'Ajeno', repo: 'modulo-ajeno', estado: 'produccion', riesgo: 'bajo' as const },
  { id: 'viejo', nombre: 'Viejo', repo: 'modulo-viejo', estado: 'retirado', riesgo: 'bajo' as const },
];

/** Entrada simulada (ADR 0022): registra lo que le llega por HTTP y por upgrade. */
function entradaFalsa() {
  const vistos: { url: string; headers: IncomingHttpHeaders; ws: boolean }[] = [];
  const srv: Server = createServer((req, res) => {
    vistos.push({ url: req.url ?? '', headers: req.headers, ws: false });
    res.setHeader('set-cookie', 'robo=1');
    res.end('editor');
  });
  srv.on('upgrade', (req, socket) => {
    vistos.push({ url: req.url ?? '', headers: req.headers, ws: true });
    srv.once('close', () => socket.destroy());
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (d: Buffer) => socket.write(`eco:${d.toString()}`));
  });
  return { srv, vistos };
}

function gestorFalso(): GestorStudio & { pedidos: PedidoWorkspace[] } {
  const pedidos: PedidoWorkspace[] = [];
  const estado = (sub: string, modulo: string): EstadoWorkspace => ({ nombre: nombreWorkspace(sub, modulo), modulo, repo: `modulo-${modulo}`, corriendo: true });
  return {
    pedidos,
    asegurar: async (p) => (pedidos.push(p), estado(p.sub, p.modulo)),
    detener: async () => undefined,
    estado: async (sub, modulo) => (modulo === 'sin-ws' ? null : estado(sub, modulo)),
  };
}

const abiertos: { cerrar: () => Promise<void> }[] = [];
afterEach(async () => {
  for (const a of abiertos.splice(0)) await a.cerrar();
});

async function montar(roles: RolesUsuario = CREADORA) {
  const entrada = entradaFalsa();
  await new Promise<void>((r) => entrada.srv.listen(0, '127.0.0.1', r));
  const puerto = (entrada.srv.address() as AddressInfo).port;
  const sesiones = new AlmacenSesionesMemoria({ ttlMs: 60_000 });
  const app: FastifyInstance = Fastify();
  await app.register(cookie, { secret: SECRETO_COOKIE });
  app.decorateRequest('usuario', null);
  app.addHook('onRequest', async (req) => {
    const v = req.cookies[COOKIE_SESION];
    const r = v ? req.unsignCookie(v) : null;
    req.usuario = r?.valid && r.value ? await sesiones.obtener(r.value) : null;
  });
  const gestor = gestorFalso();
  const proveedor: ProveedorRoles = { obtenerRoles: async () => roles };
  await app.register(async (scope) => registrarStudio(scope, { gestor, registry: () => REGISTRY, roles: proveedor, sesiones, entradaUrl: `http://127.0.0.1:${puerto}`, entradaSecreto: SECRETO_ENTRADA }));
  await app.listen({ port: 0, host: '127.0.0.1' });
  abiertos.push({ cerrar: async () => { await app.close(); entrada.srv.closeAllConnections(); entrada.srv.close(); } });
  const sesion = async (sub: string) => app.signCookie(await sesiones.crear({ sub, email: `${sub}@ejemplo.test`, nombre: null, dominio: null }));
  return { app, gestor, entrada, sesion, puertoApi: (app.server.address() as AddressInfo).port };
}

describe('Studio (ADR 0024)', () => {
  it('abre el workspace de la persona y devuelve la URL del editor', async () => {
    const { app, gestor, sesion } = await montar();
    const r = await app.inject({ method: 'POST', url: '/workspaces/notas-piloto/abrir', cookies: { [COOKIE_SESION]: await sesion('ana') } });
    expect(r.statusCode).toBe(200);
    expect(gestor.pedidos[0]).toEqual({ sub: 'ana', github: 'Ana-Dev', modulo: 'notas-piloto' });
    expect(r.json()).toMatchObject({ url: `/studio/w/${nombreWorkspace('ana', 'notas-piloto')}/?folder=/home/coder/proyecto` });
  });

  it('exige sesión, rol creador y cuenta de GitHub', async () => {
    const sinSesion = await (await montar()).app.inject({ method: 'POST', url: '/workspaces/notas-piloto/abrir' });
    expect(sinSesion.statusCode).toBe(401);
    const m = await montar({ ...CREADORA, plataforma: ['usuario'] });
    const sinRol = await m.app.inject({ method: 'POST', url: '/workspaces/notas-piloto/abrir', cookies: { [COOKIE_SESION]: await m.sesion('ana') } });
    expect(sinRol.statusCode).toBe(403);
    const g = await montar({ plataforma: ['creador'], modulos: {}, empresas: [] });
    const sinGithub = await g.app.inject({ method: 'GET', url: '/workspaces/notas-piloto', cookies: { [COOKIE_SESION]: await g.sesion('ana') } });
    expect(sinGithub.statusCode).toBe(403);
  });

  it('pasa el editor por HTTP con el secreto, sin la cookie de la plataforma y sin dejar fijar cookies', async () => {
    const { app, entrada, sesion } = await montar();
    const nombre = nombreWorkspace('ana', 'notas-piloto');
    const r = await app.inject({ method: 'GET', url: `/studio/w/${nombre}/static/x.js?v=1`, cookies: { [COOKIE_SESION]: await sesion('ana') } });
    expect(r.statusCode).toBe(200);
    expect(r.body).toBe('editor');
    expect(r.headers['set-cookie']).toBeUndefined();
    const visto = entrada.vistos[0];
    expect(visto?.url).toBe(`/w/${nombre}/static/x.js?v=1`);
    expect(visto?.headers['x-plataforma-entrada']).toBe(SECRETO_ENTRADA);
    expect(visto?.headers.cookie).toBeUndefined();
  });

  it('no deja entrar al workspace de otra persona ni a nombres inválidos', async () => {
    const { app, entrada, sesion } = await montar();
    const ajeno = nombreWorkspace('beto', 'notas-piloto');
    const r = await app.inject({ method: 'GET', url: `/studio/w/${ajeno}/`, cookies: { [COOKIE_SESION]: await sesion('ana') } });
    expect(r.statusCode).toBe(404);
    const raro = await app.inject({ method: 'GET', url: '/studio/w/plat-ws-salida/', cookies: { [COOKIE_SESION]: await sesion('ana') } });
    expect(raro.statusCode).toBe(404);
    expect(entrada.vistos).toHaveLength(0);
  });

  it('sin sesión, el navegador va al login; sin barra final, redirige', async () => {
    const { app, sesion } = await montar();
    const nombre = nombreWorkspace('ana', 'notas-piloto');
    const login = await app.inject({ method: 'GET', url: `/studio/w/${nombre}/`, headers: { accept: 'text/html' } });
    expect(login.statusCode).toBe(302);
    expect(login.headers.location).toContain('/auth/login?returnTo=');
    const barra = await app.inject({ method: 'GET', url: `/studio/w/${nombre}?folder=x`, cookies: { [COOKIE_SESION]: await sesion('ana') } });
    expect(barra.headers.location).toBe(`/studio/w/${nombre}/?folder=x`);
  });

  it('pasa el WebSocket de la dueña con el secreto y sin cookie; rechaza a otra persona y sin sesión', async () => {
    const { entrada, sesion, puertoApi } = await montar();
    const nombre = nombreWorkspace('ana', 'notas-piloto');
    const upgrade = (cookieHeader?: string, ws = nombre) =>
      new Promise<{ status: number; eco?: string }>((resolver) => {
        const req = pedirHttp({ host: '127.0.0.1', port: puertoApi, path: `/studio/w/${ws}/stable-123?reconnectionToken=x`, headers: { connection: 'Upgrade', upgrade: 'websocket', ...(cookieHeader ? { cookie: cookieHeader } : {}) } });
        req.on('upgrade', (res, socket) => {
          socket.once('data', (d: Buffer) => { resolver({ status: res.statusCode ?? 0, eco: d.toString() }); socket.destroy(); });
          socket.write('hola');
        });
        req.on('response', (res) => { resolver({ status: res.statusCode ?? 0 }); res.resume(); });
        req.end();
      });

    const ok = await upgrade(`${COOKIE_SESION}=${await sesion('ana')}`);
    expect(ok).toEqual({ status: 101, eco: 'eco:hola' });
    const visto = entrada.vistos.find((v) => v.ws);
    expect(visto?.url).toBe(`/w/${nombre}/stable-123?reconnectionToken=x`);
    expect(visto?.headers['x-plataforma-entrada']).toBe(SECRETO_ENTRADA);
    expect(visto?.headers.cookie).toBeUndefined();

    expect((await upgrade()).status).toBe(401);
    expect((await upgrade(`${COOKIE_SESION}=${await sesion('beto')}`)).status).toBe(404);
    expect((await upgrade(`${COOKIE_SESION}=falsa`)).status).toBe(401);
    expect(entrada.vistos.filter((v) => v.ws)).toHaveLength(1);
  });

  it('estado y detener', async () => {
    const { app, sesion } = await montar();
    const c = { [COOKIE_SESION]: await sesion('ana') };
    expect((await app.inject({ method: 'GET', url: '/workspaces/sin-ws', cookies: c })).json()).toEqual({ modulo: 'sin-ws', existe: false });
    expect((await app.inject({ method: 'GET', url: '/workspaces/notas-piloto', cookies: c })).json()).toMatchObject({ corriendo: true });
    expect((await app.inject({ method: 'POST', url: '/workspaces/notas-piloto/detener', cookies: c })).statusCode).toBe(204);
    expect((await app.inject({ method: 'POST', url: '/workspaces/X/abrir', cookies: c })).statusCode).toBe(400);
    expect(hashPersona('ana')).toHaveLength(10);
  });
});

describe('Studio: módulos que cada persona puede trabajar', () => {
  it('lista solo módulos vigentes donde tiene rol, con su rama y el estado del workspace', async () => {
    const { app, sesion } = await montar();
    const r = await app.inject({ method: 'GET', url: '/workspaces', cookies: { [COOKIE_SESION]: await sesion('ana') } });
    expect(r.statusCode).toBe(200);
    const cuerpo = r.json() as { rama: string; modulos: { id: string; workspace: unknown }[] };
    expect(cuerpo.rama).toBe('ws/ana-dev');
    expect(cuerpo.modulos.map((m) => m.id)).toEqual(['notas-piloto', 'sin-ws']);
    expect(cuerpo.modulos[1]?.workspace).toBeNull();
  });

  it('admin_plataforma ve todos los vigentes; nadie ve los retirados', async () => {
    const m = await montar({ ...CREADORA, plataforma: ['creador', 'admin_plataforma'], modulos: {} });
    const r = await m.app.inject({ method: 'GET', url: '/workspaces', cookies: { [COOKIE_SESION]: await m.sesion('ana') } });
    expect((r.json() as { modulos: { id: string }[] }).modulos.map((x) => x.id)).toEqual(['notas-piloto', 'sin-ws', 'ajeno']);
  });

  it('sin rol en el módulo no abre el workspace ni entra al editor (aunque sea suyo)', async () => {
    const { app, gestor, entrada, sesion } = await montar();
    const c = { [COOKIE_SESION]: await sesion('ana') };
    expect((await app.inject({ method: 'POST', url: '/workspaces/ajeno/abrir', cookies: c })).statusCode).toBe(403);
    expect(gestor.pedidos).toHaveLength(0);
    const propioSinRol = nombreWorkspace('ana', 'ajeno');
    expect((await app.inject({ method: 'GET', url: `/studio/w/${propioSinRol}/`, cookies: c })).statusCode).toBe(404);
    expect(entrada.vistos).toHaveLength(0);
  });
});
