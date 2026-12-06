import { describe, expect, it } from 'vitest';
import type { EstadoModulo, Modulo } from '../src/api.js';
import { ordenInicio, PRESENTACION_ESTADO, primerNombre, resumenEstados } from '../src/inicio-logica.js';

const m = (id: string, estado: EstadoModulo): Modulo => ({
  id,
  nombre: id,
  seccion: 'Sistemas',
  url: `/m/${id}/`,
  area: 'Sistemas',
  estado,
  riesgo: 'bajo',
});

describe('inicio', () => {
  it('cuenta los módulos por etapa (propuestos cuentan como desarrollo)', () => {
    const r = resumenEstados([m('a', 'produccion'), m('b', 'staging'), m('c', 'en_desarrollo'), m('d', 'propuesto'), m('e', 'deprecado')]);
    expect(r).toEqual({ produccion: 1, staging: 1, desarrollo: 2 });
    expect(resumenEstados([])).toEqual({ produccion: 0, staging: 0, desarrollo: 0 });
  });

  it('ordena producción, staging y el resto, conservando el orden del menú dentro de cada grupo', () => {
    const orden = ordenInicio([m('x', 'en_desarrollo'), m('s', 'staging'), m('p1', 'produccion'), m('y', 'propuesto'), m('p2', 'produccion')]);
    expect(orden.map((x) => x.id)).toEqual(['p1', 'p2', 's', 'x', 'y']);
  });

  it('saluda por el primer nombre o, si no hay, por la parte local del email', () => {
    expect(primerNombre('Ana María Pérez', 'ana@ejemplo.test')).toBe('Ana');
    expect(primerNombre('   ', 'ana@ejemplo.test')).toBe('ana');
    expect(primerNombre(null, null)).toBe('');
  });

  it('tiene presentación para todos los estados del registry', () => {
    const estados: EstadoModulo[] = ['propuesto', 'en_desarrollo', 'staging', 'produccion', 'deprecado', 'retirado'];
    for (const e of estados) expect(PRESENTACION_ESTADO[e].etiqueta).not.toBe('');
  });
});
