import { esquemaModulo, type ModuloRegistry } from '@plataforma/contracts';
import { ErrorGitHub, type ClienteGitHub, type Metodo } from '@plataforma/github';
import { stringify } from 'yaml';
import { describe, expect, it } from 'vitest';
import { ProveedorRolesConRegistry, type RolesUsuario } from '../src/auth/roles.js';
import { crearRegistryRemoto } from '../src/registry/remoto.js';
import { puedeEditar } from '../src/workspace/rutas-studio.js';

const USUARIO = { sub: 's', email: 'ana@ejemplo.test', nombre: 'Ana', dominio: null };
const CREADORA: RolesUsuario = { plataforma: ['creador'], modulos: {}, empresas: [], github: 'Ana-Dev' };

const modulo = (id: string, responsable: string, estado: ModuloRegistry['estado'] = 'propuesto'): ModuloRegistry =>
  esquemaModulo.parse({
    id,
    nombre: id,
    objetivo: 'x',
    area: 'Sistemas',
    empresas: ['acopio'],
    duenos: { product_owner: 'po', responsable_tecnico: responsable },
    repo: `modulo-${id}`,
    plantilla: 'plantilla-modulo@0.8.1',
    estado,
    riesgo: 'bajo',
    criticidad: 'baja',
    sox: { en_alcance: false, justificacion: 'x' },
    datos: { clasificacion: 'interna', datos_personales: false },
    agente: { habilitado: false },
    menu: { seccion: 'Sistemas', orden: 1 },
  });

const REGISTRY = [modulo('solicitudes', 'ana-dev'), modulo('compras', 'otro-dev'), modulo('viejo', 'ana-dev', 'retirado')];

describe('acceso de desarrollo desde el registry (ADR 0030)', () => {
  const con = (roles: RolesUsuario) => new ProveedorRolesConRegistry({ obtenerRoles: async () => roles }, () => REGISTRY);

  it('la responsable técnica de un módulo lo puede trabajar en el Studio, sin roles sobre sus datos', async () => {
    const r = await con(CREADORA).obtenerRoles(USUARIO);
    expect(r.desarrollo).toEqual(['solicitudes']);
    expect(r.modulos).toEqual({});
    expect(puedeEditar(r, 'solicitudes')).toBe(true);
    expect(puedeEditar(r, 'compras')).toBe(false);
    // Un módulo retirado no da acceso.
    expect(puedeEditar(r, 'viejo')).toBe(false);
  });

  it('sin rol creador o sin cuenta de GitHub no suma nada', async () => {
    expect((await con({ ...CREADORA, plataforma: ['usuario'] }).obtenerRoles(USUARIO)).desarrollo).toBeUndefined();
    const sinGithub: RolesUsuario = { plataforma: ['creador'], modulos: {}, empresas: [] };
    expect((await con(sinGithub).obtenerRoles(USUARIO)).desarrollo).toBeUndefined();
  });

  it('conserva los roles del proveedor, pero un rol de uso no da acceso al código (ADR 0033)', async () => {
    const r = await con({ ...CREADORA, modulos: { compras: ['lector', 'operador'] } }).obtenerRoles(USUARIO);
    expect(r.modulos).toEqual({ compras: ['lector', 'operador'] });
    expect(puedeEditar(r, 'compras')).toBe(false);
  });

  it('ADR 0034: una Champion sin cuenta de GitHub accede por su alias interno', async () => {
    const champion: RolesUsuario = { plataforma: ['creador'], modulos: {}, empresas: [], alias: 'ana-dev' };
    const r = await con(champion).obtenerRoles(USUARIO);
    expect(r.desarrollo).toEqual(['solicitudes']);
    expect(puedeEditar(r, 'solicitudes')).toBe(true);
  });

  it('admin_plataforma (Sistemas) puede trabajar cualquier módulo', () => {
    expect(puedeEditar({ plataforma: ['admin_plataforma'], modulos: {}, empresas: [] }, 'compras')).toBe(true);
  });
});

describe('registry leído de GitHub (ADR 0030)', () => {
  const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64');

  function ghFalso(archivos: Record<string, { sha: string; texto: string }>, falla = false) {
    const pedidos: string[] = [];
    const gh: ClienteGitHub = {
      async pedir<T>(metodo: Metodo, ruta: string) {
        pedidos.push(`${metodo} ${ruta}`);
        if (falla) throw new ErrorGitHub(502, metodo, ruta, 'Server Error');
        if (ruta.includes('/git/trees/main')) {
          const tree = [
            { path: 'README.md', type: 'blob', sha: 'r' },
            { path: 'registry', type: 'tree', sha: 't' },
            ...Object.entries(archivos).map(([path, a]) => ({ path, type: 'blob', sha: a.sha })),
          ];
          return { tree } as T;
        }
        const sha = ruta.split('/').at(-1);
        const a = Object.values(archivos).find((x) => x.sha === sha);
        return { content: b64(a?.texto ?? '') } as T;
      },
      async buscar() {
        return null;
      },
    };
    return { gh, pedidos };
  }

  const log = { info: () => undefined, warn: () => undefined };

  it('lee los YAML de main, ignora los inválidos y solo baja los que cambiaron', async () => {
    const archivos: Record<string, { sha: string; texto: string }> = {
      'registry/solicitudes.yaml': { sha: 'a1', texto: stringify(modulo('solicitudes', 'ana-dev')) },
      'registry/roto.yaml': { sha: 'b1', texto: 'id: roto\nnombre: [' },
      'registry/otro-id.yaml': { sha: 'c1', texto: stringify(modulo('compras', 'x')) },
    };
    const { gh, pedidos } = ghFalso(archivos);
    const r = crearRegistryRemoto({ gh, org: 'o', local: () => [], log });
    await r.sincronizar();
    expect(r.actual().map((m) => m.id)).toEqual(['solicitudes']);

    pedidos.length = 0;
    await r.sincronizar();
    expect(pedidos).toEqual(['GET /repos/o/plataforma/git/trees/main?recursive=1']);

    archivos['registry/compras.yaml'] = { sha: 'd1', texto: stringify(modulo('compras', 'otro-dev')) };
    await r.sincronizar();
    expect(r.actual().map((m) => m.id)).toEqual(['compras', 'solicitudes']);
  });

  it('usa el local hasta la primera sincronización y si GitHub falla', async () => {
    const local = [modulo('local', 'x')];
    const r = crearRegistryRemoto({ gh: ghFalso({}, true).gh, org: 'o', local: () => local, log });
    expect(r.actual()).toBe(local);
    await expect(r.sincronizar()).rejects.toThrow('502');
    expect(r.actual()).toBe(local);
  });
});
