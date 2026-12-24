import { describe, expect, it } from 'vitest';
import type { PermisosModulo, VistaPermisos } from '../src/api.js';
import { filtrarPermisos, resumenPermisos, textoPar, veTodosLosPermisos } from '../src/permisos-logica.js';

const pagos: PermisosModulo = {
  id: 'pagos',
  nombre: 'Pagos',
  area: 'Finanzas',
  riesgo: 'alto',
  sox: true,
  productOwner: 'po-pagos',
  rolesIncompatibles: [['comercial', 'tesoreria']],
  asignaciones: [
    { email: 'ana@ejemplo.test', roles: ['comercial', 'tesoreria'], conflictos: [['comercial', 'tesoreria']] },
    { email: 'zoe@ejemplo.test', roles: ['tesoreria'], conflictos: [] },
  ],
};
const compras: PermisosModulo = { ...pagos, id: 'compras', nombre: 'Compras', rolesIncompatibles: [], asignaciones: [{ email: 'leo@ejemplo.test', roles: ['lector'], conflictos: [] }] };

describe('vista de permisos (ADR 0032)', () => {
  it('solo admin_plataforma y auditor ven la entrada del menú', () => {
    expect(veTodosLosPermisos({ sub: 's', email: null, nombre: null, roles: { plataforma: ['auditor'] } })).toBe(true);
    expect(veTodosLosPermisos({ sub: 's', email: null, nombre: null, roles: { plataforma: ['creador', 'usuario'] } })).toBe(false);
    expect(veTodosLosPermisos({ sub: 's', email: null, nombre: null })).toBe(false);
  });

  it('filtra por módulo, persona o rol', () => {
    expect(filtrarPermisos([pagos, compras], '')).toHaveLength(2);
    expect(filtrarPermisos([pagos, compras], 'compr').map((m) => m.id)).toEqual(['compras']);
    expect(filtrarPermisos([pagos, compras], 'ZOE')[0]?.asignaciones.map((a) => a.email)).toEqual(['zoe@ejemplo.test']);
    expect(filtrarPermisos([pagos, compras], 'lector').map((m) => m.id)).toEqual(['compras']);
    expect(filtrarPermisos([pagos, compras], 'nadie')).toEqual([]);
  });

  it('resume totales y arma el texto del par', () => {
    const v: VistaPermisos = { alcance: 'todos', modulos: [pagos, compras], huerfanas: [{ email: 'x@ejemplo.test', modulo: 'viejo', roles: ['lector'] }] };
    expect(resumenPermisos(v)).toEqual({ modulos: 2, asignaciones: 3, conflictos: 1, huerfanas: 1 });
    expect(textoPar(['comercial', 'tesoreria'])).toBe('comercial + tesoreria');
  });
});
