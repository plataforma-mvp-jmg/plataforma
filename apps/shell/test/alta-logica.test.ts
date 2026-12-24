import { describe, expect, it } from 'vitest';
import { idDesdeNombre, parsearIncompatibles, riesgoMinimo, validarAlta } from '../src/alta-logica.js';
import type { PedidoAlta } from '../src/api.js';

const BASE: PedidoAlta = {
  id: 'solicitudes-internas',
  nombre: 'Solicitudes internas',
  objetivo: 'Registrar las solicitudes internas.',
  area: 'Administración',
  empresas: ['acopio'],
  productOwner: 'pablo-po',
  riesgo: 'bajo',
  criticidad: 'baja',
  clasificacion: 'interna',
  datosPersonales: false,
  sox: false,
  justificacionSox: 'Sin información financiera.',
  seccion: 'Administración',
  rolesIncompatibles: [],
};

describe('alta de módulos', () => {
  it('sugiere el id desde el nombre', () => {
    expect(idDesdeNombre('Solicitudes de Compras — Área Técnica')).toBe('solicitudes-de-compras-area-tecnica');
    expect(idDesdeNombre('2026 Ñandú')).toBe('nandu');
    expect(idDesdeNombre('x'.repeat(60))).toHaveLength(41);
  });

  it('calcula el riesgo mínimo por los datos', () => {
    expect(riesgoMinimo(BASE)).toBe('bajo');
    expect(riesgoMinimo({ ...BASE, datosPersonales: true })).toBe('medio');
    expect(riesgoMinimo({ ...BASE, clasificacion: 'confidencial' })).toBe('medio');
    expect(riesgoMinimo({ ...BASE, sox: true })).toBe('alto');
    expect(riesgoMinimo({ ...BASE, clasificacion: 'restringida' })).toBe('alto');
  });

  it('valida el formulario', () => {
    expect(validarAlta(BASE, 'ana-dev')).toBeNull();
    expect(validarAlta({ ...BASE, id: 'ab' }, null)).toMatch(/identificador/);
    expect(validarAlta({ ...BASE, objetivo: 'corto' }, null)).toMatch(/10 caracteres/);
    expect(validarAlta({ ...BASE, empresas: [] }, null)).toMatch(/empresa/);
    expect(validarAlta({ ...BASE, productOwner: 'pablo@x.com' }, null)).toMatch(/GitHub/);
    expect(validarAlta({ ...BASE, objetivo: 'Ver https://intranet para el detalle' }, null)).toMatch(/enlaces/);
    expect(validarAlta({ ...BASE, datosPersonales: true }, null)).toMatch(/menor que medio/);
    expect(validarAlta({ ...BASE, sox: true, riesgo: 'alto', productOwner: 'ana-dev' }, 'Ana-Dev')).toMatch(/otra persona/);
    expect(validarAlta({ ...BASE, nombre: ' ' }, null)).toMatch(/nombre/);
    expect(validarAlta({ ...BASE, area: '' }, null)).toMatch(/área/);
    expect(validarAlta({ ...BASE, seccion: '' }, null)).toMatch(/sección/);
    expect(validarAlta({ ...BASE, justificacionSox: '' }, null)).toMatch(/SOX/);
  });
});

describe('parsearIncompatibles (ADR 0032)', () => {
  it('vacío o solo espacios: sin pares', () => {
    expect(parsearIncompatibles('')).toEqual({ pares: [] });
    expect(parsearIncompatibles('  \n\n ')).toEqual({ pares: [] });
  });

  it('un par por línea, con +, coma o barra, y pasa a minúsculas', () => {
    expect(parsearIncompatibles('Comercial + tesoreria\ncompras, aprobador\r\ncarga/control')).toEqual({
      pares: [
        ['comercial', 'tesoreria'],
        ['compras', 'aprobador'],
        ['carga', 'control'],
      ],
    });
  });

  it.each([
    ['comercial', /Línea 1: escribí dos roles/],
    ['a + b + c', /Línea 1: escribí dos roles/],
    ['\ncomercial + tesorería', /Línea 2: los roles van en minúsculas/],
    ['jefe de area + tesoreria', /minúsculas, sin espacios/],
    ['tesoreria + tesoreria', /consigo mismo/],
    ['comercial + tesoreria\ntesoreria + comercial', /Línea 2: ese par ya está/],
  ])('rechaza "%s"', (texto, error) => {
    const r = parsearIncompatibles(texto);
    expect('error' in r ? r.error : '').toMatch(error);
  });

  it('hasta 20 pares', () => {
    const texto = Array.from({ length: 21 }, (_, i) => `rol${i}a + rol${i}b`).join('\n');
    expect(parsearIncompatibles(texto)).toEqual({ error: 'Hasta 20 pares de roles incompatibles.' });
  });
});
