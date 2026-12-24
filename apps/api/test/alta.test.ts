import { esquemaModulo, type ModuloRegistry } from '@plataforma/contracts';
import { ErrorGitHub, type ClienteGitHub, type Metodo } from '@plataforma/github';
import Fastify, { type FastifyInstance } from 'fastify';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import type { ProveedorRoles, RolesUsuario } from '../src/auth/roles.js';
import { cuerpoAlta, moduloDesdePedido, pedidoAlta, plantillaVigente, registrarAlta, yamlModulo, type PedidoAlta } from '../src/workspace/rutas-alta.js';

const CREADORA: RolesUsuario = { plataforma: ['creador'], modulos: {}, empresas: [], github: 'ana-dev' };

const existente = (id: string, plantilla: string): ModuloRegistry => ({
  id,
  nombre: id,
  objetivo: 'x',
  area: 'Sistemas',
  empresas: ['acopio'],
  duenos: { product_owner: 'po', responsable_tecnico: 'rt' },
  repo: `modulo-${id}`,
  plantilla,
  estado: 'produccion',
  riesgo: 'bajo',
  criticidad: 'baja',
  sox: { en_alcance: false, justificacion: 'x' },
  datos: { clasificacion: 'interna', datos_personales: false },
  agente: { habilitado: false },
  menu: { seccion: 'Sistemas', orden: 1 },
});
const REGISTRY = [existente('notas-piloto', 'plantilla-modulo@0.7.3'), existente('tareas-piloto', 'plantilla-modulo@0.10.1')];

const PEDIDO: PedidoAlta = {
  id: 'solicitudes-internas',
  nombre: 'Solicitudes internas',
  objetivo: 'Registrar y seguir las solicitudes internas de Administración.',
  area: 'Administración',
  empresas: ['acopio', 'insumos'],
  productOwner: 'pablo-po',
  riesgo: 'medio',
  criticidad: 'media',
  clasificacion: 'interna',
  datosPersonales: false,
  sox: false,
  justificacionSox: 'No toca información financiera.',
  seccion: 'Administración',
  rolesIncompatibles: [],
};

function ghFalso(o: { existeArchivo?: boolean; existeRama?: boolean; fallaPut?: boolean } = {}) {
  const pedidos: { metodo: Metodo; ruta: string; cuerpo?: unknown }[] = [];
  const gh: ClienteGitHub = {
    async pedir<T>(metodo: Metodo, ruta: string, cuerpo?: unknown) {
      pedidos.push({ metodo, ruta, cuerpo });
      if (metodo === 'GET' && ruta.endsWith('/git/ref/heads/main')) return { object: { sha: 'abc123' } } as T;
      if (metodo === 'PUT' && o.fallaPut) throw new ErrorGitHub(422, metodo, ruta, 'x');
      if (metodo === 'POST' && ruta.endsWith('/pulls')) return { number: 70, html_url: 'https://github.com/org-x/plataforma/pull/70' } as T;
      return {} as T;
    },
    async buscar<T>(ruta: string) {
      pedidos.push({ metodo: 'GET', ruta });
      if (ruta.includes('/contents/') && o.existeArchivo) return {} as T;
      if (ruta.includes('/git/ref/heads/alta/') && o.existeRama) return {} as T;
      return null;
    },
  };
  return { gh, pedidos };
}

async function crearApp(roles: RolesUsuario, gh: ClienteGitHub): Promise<FastifyInstance> {
  const app = Fastify();
  app.decorateRequest('usuario', null);
  app.addHook('onRequest', async (req) => {
    const sub = req.headers['x-sub'];
    req.usuario = typeof sub === 'string' ? { sub, email: `${sub}@ejemplo.test`, nombre: null, dominio: null } : null;
  });
  const proveedor: ProveedorRoles = { obtenerRoles: async () => roles };
  registrarAlta(app, { roles: proveedor, registry: () => REGISTRY, gh, org: 'org-x' });
  return app;
}

const pedir = (app: FastifyInstance, payload: unknown, sub: string | null = 'ana') =>
  app.inject({ method: 'POST', url: '/studio/altas', headers: sub ? { 'x-sub': sub } : {}, payload: payload as object });

describe('alta de módulos (ADR 0028)', () => {
  it('crea la rama, el YAML válido y el PR con la declaración de IA y quién lo pidió', async () => {
    const { gh, pedidos } = ghFalso();
    const app = await crearApp(CREADORA, gh);
    const r = await pedir(app, PEDIDO);
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ url: 'https://github.com/org-x/plataforma/pull/70', numero: 70 });

    const ref = pedidos.find((p) => p.metodo === 'POST' && p.ruta.endsWith('/git/refs'));
    expect(ref?.cuerpo).toEqual({ ref: 'refs/heads/alta/solicitudes-internas', sha: 'abc123' });
    const put = pedidos.find((p) => p.metodo === 'PUT');
    expect(put?.ruta).toBe('/repos/org-x/plataforma/contents/registry/solicitudes-internas.yaml');
    const yaml = Buffer.from((put?.cuerpo as { content: string }).content, 'base64').toString('utf8');
    const modulo = esquemaModulo.parse(parse(yaml));
    expect(modulo).toMatchObject({
      id: 'solicitudes-internas',
      repo: 'modulo-solicitudes-internas',
      plantilla: 'plantilla-modulo@0.10.1',
      estado: 'propuesto',
      duenos: { product_owner: 'pablo-po', responsable_tecnico: 'ana-dev' },
    });
    const pr = pedidos.find((p) => p.ruta.endsWith('/pulls'))?.cuerpo as { body: string; head: string };
    expect(pr.head).toBe('alta/solicitudes-internas');
    expect(pr.body.startsWith('## Asistencia de IA\n\n- Herramienta: ninguna')).toBe(true);
    expect(pr.body).toContain('**ana-dev**');
    expect(pr.body).not.toContain('@ejemplo.test');
  });

  it('exige sesión, rol creador y cuenta de GitHub', async () => {
    const { gh } = ghFalso();
    expect((await pedir(await crearApp(CREADORA, gh), PEDIDO, null)).statusCode).toBe(401);
    expect((await pedir(await crearApp({ ...CREADORA, plataforma: ['usuario'] }, gh), PEDIDO)).statusCode).toBe(403);
    const sinGithub: RolesUsuario = { plataforma: ['creador'], modulos: {}, empresas: [] };
    expect((await pedir(await crearApp(sinGithub, gh), PEDIDO)).statusCode).toBe(403);
  });

  it('valida el formulario y las reglas del registry', async () => {
    const { gh, pedidos } = ghFalso();
    const app = await crearApp(CREADORA, gh);
    expect((await pedir(app, { ...PEDIDO, id: 'Mal Id' })).statusCode).toBe(400);
    expect((await pedir(app, { ...PEDIDO, empresas: ['otra'] })).statusCode).toBe(400);
    expect((await pedir(app, { ...PEDIDO, nombre: 'linea\nnueva' })).statusCode).toBe(400);
    expect((await pedir(app, { ...PEDIDO, extra: 1 })).statusCode).toBe(400);
    // Riesgo alto: PO y responsable técnico distintos (el responsable es quien pide).
    expect((await pedir(app, { ...PEDIDO, riesgo: 'alto', productOwner: 'ana-dev' })).statusCode).toBe(422);
    // Datos personales con riesgo bajo: no.
    expect((await pedir(app, { ...PEDIDO, riesgo: 'bajo', datosPersonales: true })).statusCode).toBe(422);
    // URLs no permitidas (P7).
    expect((await pedir(app, { ...PEDIDO, objetivo: 'Ver https://ejemplo.test por detalles del proceso' })).statusCode).toBe(422);
    expect(pedidos).toHaveLength(0);
  });

  it('no duplica: id en el registry local, en main o con un alta en curso', async () => {
    const local = await pedir(await crearApp(CREADORA, ghFalso().gh), { ...PEDIDO, id: 'notas-piloto' });
    expect(local.statusCode).toBe(409);
    expect((await pedir(await crearApp(CREADORA, ghFalso({ existeArchivo: true }).gh), PEDIDO)).statusCode).toBe(409);
    const enCurso = ghFalso({ existeRama: true });
    expect((await pedir(await crearApp(CREADORA, enCurso.gh), PEDIDO)).statusCode).toBe(409);
    expect(enCurso.pedidos.some((p) => p.metodo === 'POST')).toBe(false);
  });

  it('si GitHub falla después de crear la rama, la borra', async () => {
    const { gh, pedidos } = ghFalso({ fallaPut: true });
    const r = await pedir(await crearApp(CREADORA, gh), PEDIDO);
    expect(r.statusCode).toBe(502);
    expect(pedidos.at(-1)).toMatchObject({ metodo: 'DELETE', ruta: '/repos/org-x/plataforma/git/refs/heads/alta/solicitudes-internas' });
  });
});

describe('piezas del alta', () => {
  it('elige la plantilla más nueva por versión semántica', () => {
    expect(plantillaVigente(REGISTRY)).toBe('plantilla-modulo@0.10.1');
    expect(plantillaVigente([])).toBeNull();
  });

  it('el YAML generado pasa el esquema y el cuerpo resume el pedido', () => {
    const m = moduloDesdePedido({ ...PEDIDO, empresas: ['acopio', 'acopio'] }, 'ana-dev', 'plantilla-modulo@1.0.0');
    expect(m.empresas).toEqual(['acopio']);
    expect(esquemaModulo.safeParse(parse(yamlModulo(m))).success).toBe(true);
    expect(cuerpoAlta(m, 'ana-dev')).toContain('`modulo-solicitudes-internas`');
    // Sin pares, la ficha no lleva el campo.
    expect(m.roles_incompatibles).toBeUndefined();
  });

  it('ADR 0032: los roles incompatibles del pedido van a la ficha y al cuerpo del PR', () => {
    const m = moduloDesdePedido({ ...PEDIDO, rolesIncompatibles: [['comercial', 'tesoreria']] }, 'ana-dev', 'plantilla-modulo@1.0.0');
    expect(m.roles_incompatibles).toEqual([['comercial', 'tesoreria']]);
    expect(esquemaModulo.safeParse(parse(yamlModulo(m))).success).toBe(true);
    expect(cuerpoAlta(m, 'ana-dev')).toContain('Roles incompatibles (ADR 0032): comercial + tesoreria');
  });

  it('ADR 0032: el pedido sin el campo sigue siendo válido y rechaza roles mal escritos', () => {
    const sinCampo: Record<string, unknown> = { ...PEDIDO };
    delete sinCampo['rolesIncompatibles'];
    expect(pedidoAlta.parse(sinCampo).rolesIncompatibles).toEqual([]);
    expect(pedidoAlta.safeParse({ ...PEDIDO, rolesIncompatibles: [['Comercial', 'tesoreria']] }).success).toBe(false);
    expect(pedidoAlta.safeParse({ ...PEDIDO, rolesIncompatibles: [['comercial']] }).success).toBe(false);
  });
});
