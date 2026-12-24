import { esquemaModulo, type ModuloRegistry } from '@plataforma/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  aplicarSegregacion,
  conflictosDeSegregacion,
  ProveedorRolesConRegistry,
  rolesParaAudiencia,
  type RolesUsuario,
} from '../src/auth/roles.js';

const USUARIO = { sub: 's', email: 'ana@ejemplo.test', nombre: 'Ana', dominio: null };

const modulo = (id: string, extra: Partial<ModuloRegistry> = {}): ModuloRegistry =>
  esquemaModulo.parse({
    id,
    nombre: id,
    objetivo: 'x',
    area: 'Finanzas',
    empresas: ['acopio'],
    duenos: { product_owner: 'po', responsable_tecnico: 'rt' },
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

const REGISTRY = [modulo('pagos', { roles_incompatibles: [['comercial', 'tesoreria']] }), modulo('compras')];
const roles = (modulos: Record<string, string[]>): RolesUsuario => ({ plataforma: ['usuario'], modulos, empresas: ['acopio'] });

describe('segregación de roles por módulo (ADR 0032)', () => {
  it('sin conflicto, los roles quedan como están', () => {
    const r = roles({ pagos: ['comercial'], compras: ['lector'] });
    expect(aplicarSegregacion(r, REGISTRY)).toEqual({ roles: r, conflictos: [] });
  });

  it('detecta el par en cualquier orden de asignación', () => {
    expect(conflictosDeSegregacion({ pagos: ['tesoreria', 'comercial'] }, REGISTRY)).toEqual([
      { modulo: 'pagos', par: ['comercial', 'tesoreria'] },
    ]);
  });

  it('con un par incompatible pierde todos los roles de ESE módulo y conserva los demás', () => {
    const { roles: r, conflictos } = aplicarSegregacion(roles({ pagos: ['comercial', 'tesoreria', 'lector'], compras: ['operador'] }), REGISTRY);
    expect(conflictos).toHaveLength(1);
    expect(r.modulos).toEqual({ compras: ['operador'] });
    expect(rolesParaAudiencia(r, 'modulo:pagos')).toEqual([]);
  });

  it('un módulo sin pares declarados no restringe nada', () => {
    expect(conflictosDeSegregacion({ compras: ['comercial', 'tesoreria'] }, REGISTRY)).toEqual([]);
  });

  it('el proveedor la aplica al emitir roles y lo registra sin datos personales', async () => {
    const warn = vi.fn();
    const p = new ProveedorRolesConRegistry(
      { obtenerRoles: async () => roles({ pagos: ['comercial', 'tesoreria'] }) },
      () => REGISTRY,
      { warn },
    );
    expect((await p.obtenerRoles(USUARIO)).modulos).toEqual({});
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('ana@');
  });

  it('listar devuelve las asignaciones crudas (con el conflicto) para la vista de permisos', async () => {
    const crudas = [{ email: 'ana@ejemplo.test', roles: roles({ pagos: ['comercial', 'tesoreria'] }) }];
    const p = new ProveedorRolesConRegistry({ obtenerRoles: async () => roles({}), listar: async () => crudas }, () => REGISTRY);
    expect(await p.listar()).toEqual(crudas);
    const sinListar = new ProveedorRolesConRegistry({ obtenerRoles: async () => roles({}) }, () => REGISTRY);
    expect(await sinListar.listar()).toEqual([]);
  });
});
