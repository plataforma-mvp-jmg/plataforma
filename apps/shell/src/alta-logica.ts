// Lógica pura del formulario de alta de módulos (ADR 0028). La API valida lo mismo y además el esquema del registry.
import type { PedidoAlta } from './api.js';

export const EMPRESAS = [
  { value: 'corretaje', label: 'Corretaje' },
  { value: 'acopio', label: 'Acopio' },
  { value: 'insumos', label: 'Insumos' },
] as const;

/** Sugerencia de id a partir del nombre: minúsculas, sin acentos, guiones. */
export function idDesdeNombre(nombre: string): string {
  const base = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^[0-9-]+/, '')
    .slice(0, 41)
    .replace(/-+$/, '');
  return base;
}

/** Riesgo mínimo según los datos (mismas reglas que el registry). */
export function riesgoMinimo(p: Pick<PedidoAlta, 'datosPersonales' | 'sox' | 'clasificacion'>): PedidoAlta['riesgo'] {
  if (p.sox || p.clasificacion === 'restringida') return 'alto';
  if (p.datosPersonales || p.clasificacion === 'confidencial') return 'medio';
  return 'bajo';
}

const ORDEN_RIESGO = { bajo: 0, medio: 1, alto: 2 } as const;

const ROL = /^[a-z][a-z0-9_-]{1,40}$/;

/**
 * ADR 0032: lee los roles incompatibles, un par por línea ("comercial + tesoreria"; también vale coma o barra).
 * Devuelve los pares o el primer problema, con el número de línea.
 */
export function parsearIncompatibles(texto: string): { pares: [string, string][] } | { error: string } {
  const pares: [string, string][] = [];
  const vistos = new Set<string>();
  const lineas = texto.split(/\r?\n/);
  for (const [i, linea] of lineas.entries()) {
    if (!linea.trim()) continue;
    const partes = linea.split(/[+,/]/).map((x) => x.trim().toLowerCase());
    const n = i + 1;
    if (partes.length !== 2) return { error: `Línea ${n}: escribí dos roles separados por "+", por ejemplo "comercial + tesoreria".` };
    const [a, b] = partes as [string, string];
    if (!ROL.test(a) || !ROL.test(b)) return { error: `Línea ${n}: los roles van en minúsculas, sin espacios ni acentos (letras, números, - y _).` };
    if (a === b) return { error: `Línea ${n}: un rol no puede ser incompatible consigo mismo.` };
    const clave = [a, b].sort().join('|');
    if (vistos.has(clave)) return { error: `Línea ${n}: ese par ya está.` };
    vistos.add(clave);
    pares.push([a, b]);
  }
  if (pares.length > 20) return { error: 'Hasta 20 pares de roles incompatibles.' };
  return { pares };
}

/** Devuelve el primer problema del formulario, o null si se puede enviar. */
export function validarAlta(p: PedidoAlta, solicitante: string | null): string | null {
  if (!/^[a-z][a-z0-9-]{2,40}$/.test(p.id)) return 'El identificador usa minúsculas, números y guiones, empieza con letra y tiene entre 3 y 41 caracteres.';
  if (!p.nombre.trim()) return 'Falta el nombre.';
  if (p.objetivo.trim().length < 10) return 'Contá en al menos 10 caracteres para qué sirve el módulo.';
  if (!p.area.trim()) return 'Falta el área.';
  if (p.empresas.length === 0) return 'Elegí al menos una empresa.';
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(p.productOwner)) return 'El Product Owner va con su usuario de GitHub.';
  if (!p.seccion.trim()) return 'Falta la sección del menú.';
  if (!p.justificacionSox.trim()) return 'Justificá si el módulo está o no en alcance SOX.';
  if (/:\/\/|[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(`${p.nombre} ${p.objetivo} ${p.area} ${p.seccion} ${p.justificacionSox}`)) {
    return 'No se permiten emails ni enlaces: el registro es público.';
  }
  if (ORDEN_RIESGO[p.riesgo] < ORDEN_RIESGO[riesgoMinimo(p)]) return `Con esos datos el riesgo no puede ser menor que ${riesgoMinimo(p)}.`;
  if ((p.riesgo === 'alto' || p.sox) && solicitante && p.productOwner.toLowerCase() === solicitante.toLowerCase()) {
    return 'En riesgo alto o SOX, el Product Owner tiene que ser otra persona (vos quedás como responsable técnico).';
  }
  return null;
}
