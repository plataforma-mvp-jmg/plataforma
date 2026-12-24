import { esquemaModulo, type ModuloRegistry } from '@plataforma/contracts';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { construirApp } from '../src/app.js';
import type { ProveedorIdentidad } from '../src/auth/proveedor.js';
import { SIN_ROLES, type AsignacionUsuario, type ProveedorRoles, type RolesUsuario } from '../src/auth/roles.js';
import { AlmacenSesionesMemoria } from '../src/auth/sesiones.js';
import { cargarConfig } from '../src/config.js';
import { armarVista } from '../src/permisos/rutas.js';

const modulo = (id: string, po: string, extra: Partial<ModuloRegistry> = {}): ModuloRegistry =>
  esquemaModulo.parse({
    id,
    nombre: `Módulo ${id}`,
    objetivo: 'x',
    area: 'Finanzas',
    empresas: ['acopio'],
    duenos: { product_owner: po, responsable_tecnico: 'rt-dev' },
    repo: `modulo-${id}`,
    plantilla: 'plantilla-modulo@0.8.1',
    estado: 'produccion',
    riesgo: 'alto',
    criticidad: 'alta',
    sox: { en_alcance: true, justificacion: 'x' },
    datos: { clasificacion: 'confidencial', datos_personales: false },
    agente: { habilitado: false },
    menu: { seccion: 'Finanzas', orden: 1 },
    ...extra,
  });

const REGISTRY = [
  modulo('pagos', 'po-pagos', { roles_incompatibles: [['comercial', 'tesoreria']] }),
  modulo('compras', 'po-compras'),
  modulo('viejo', 'po-pagos', { estado: 'retirado' }),
];
const r = (modulos: Record<string, string[]>, extra: Partial<RolesUsuario> = {}): RolesUsuario => ({ ...SIN_ROLES, modulos, ...extra });
const ASIGNACIONES: AsignacionUsuario[] = [
  { email: 'zoe@ejemplo.test', roles: r({ pagos: ['tesoreria'] }) },
  { email: 'ana@ejemplo.test', roles: r({ pagos: ['comercial', 'tesoreria'], compras: ['lector'] }) },
  { email: 'leo@ejemplo.test', roles: r({ fantasma: ['lector'], viejo: ['lector'] }) },
];

describe('armarVista (ADR 0032)', () => {
  it('lista asignaciones por módulo, marca conflictos y detecta huérfanas', () => {
    const v = armarVista(REGISTRY, ASIGNACIONES, 'todos', () => true);
    expect(v.modulos.map((m) => m.id)).toEqual(['compras', 'pagos']);
    const pagos = v.modulos.find((m) => m.id === 'pagos');
    expect(pagos?.rolesIncompatibles).toEqual([['comercial', 'tesoreria']]);
    expect(pagos?.asignaciones).toEqual([
      { email: 'ana@ejemplo.test', roles: ['comercial', 'tesoreria'], conflictos: [['comercial', 'tesoreria']] },
      { email: 'zoe@ejemplo.test', roles: ['tesoreria'], conflictos: [] },
    ]);
    // Un módulo retirado o inexistente no se muestra, pero su asignación queda como huérfana.
    expect(v.huerfanas).toEqual([
      { email: 'leo@ejemplo.test', modulo: 'fantasma', roles: ['lector'] },
      { email: 'leo@ejemplo.test', modulo: 'viejo', roles: ['lector'] },
    ]);
  });

  it('alcance propios: sin huérfanas', () => {
    expect(armarVista(REGISTRY, ASIGNACIONES, 'propios', (m) => m.id === 'pagos').huerfanas).toEqual([]);
  });
});

describe('GET /api/v1/permisos', () => {
  let app: FastifyInstance;
  afterEach(async () => {
    await app.close();
  });

  function crear(propios: RolesUsuario, listar = true) {
    const proveedor: ProveedorIdentidad = {
      urlLogin: async () => new URL('https://idp.test/auth'),
      completarLogin: async () => ({ sub: 's', email: 'yo@ejemplo.test', emailVerificado: true, nombre: 'Yo', dominio: null }),
    };
    const roles: ProveedorRoles = { obtenerRoles: async () => propios, ...(listar ? { listar: async () => ASIGNACIONES } : {}) };
    app = construirApp({
      config: cargarConfig({ NODE_ENV: 'test', OIDC_CLIENT_ID: 'c', OIDC_CLIENT_SECRET: 's', SESSION_SECRET: 'x'.repeat(40) }),
      roles,
      permisos: { registry: () => REGISTRY },
      auth: { proveedor, sesiones: new AlmacenSesionesMemoria({ ttlMs: 60_000 }) },
    });
  }

  async function pedir() {
    const login = await app.inject({ method: 'GET', url: '/auth/login' });
    const tx = login.cookies.find((c) => c.name === 'plat_login')?.value ?? '';
    const cb = await app.inject({ method: 'GET', url: '/auth/callback?code=a&state=b', cookies: { plat_login: tx } });
    const sesion = cb.cookies.find((c) => c.name === 'plat_sesion')?.value ?? '';
    return app.inject({ method: 'GET', url: '/api/v1/permisos', cookies: { plat_sesion: sesion } });
  }

  it('sin sesión → 401', async () => {
    crear(r({}));
    expect((await app.inject({ method: 'GET', url: '/api/v1/permisos' })).statusCode).toBe(401);
  });

  it('un usuario común (aunque tenga roles en módulos) → 403', async () => {
    crear(r({ pagos: ['comercial'] }, { plataforma: ['usuario', 'creador'], github: 'alguien' }));
    expect((await pedir()).statusCode).toBe(403);
  });

  it('auditor ve todo, sin cache', async () => {
    crear(r({}, { plataforma: ['auditor'] }));
    const res = await pedir();
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json().alcance).toBe('todos');
    expect(res.json().modulos).toHaveLength(2);
  });

  it('el PO ve solo sus módulos (match por cuenta de GitHub, sin distinguir mayúsculas)', async () => {
    crear(r({}, { plataforma: ['usuario'], github: 'PO-Pagos' }));
    const res = await pedir();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ alcance: 'propios', huerfanas: [] });
    expect(res.json().modulos.map((m: { id: string }) => m.id)).toEqual(['pagos']);
  });

  it('proveedor que no puede listar → 503', async () => {
    crear(r({}, { plataforma: ['admin_plataforma'] }), false);
    expect((await pedir()).statusCode).toBe(503);
  });
});
