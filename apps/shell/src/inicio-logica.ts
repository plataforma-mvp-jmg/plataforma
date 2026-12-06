// Lógica pura de la pantalla de inicio (testeable sin navegador).
import type { EstadoModulo, Modulo } from './api.js';

export interface PresentacionEstado {
  etiqueta: string;
  /** Color del punto del menú. */
  punto: string;
  /** Colores de la etiqueta (contraste ≥ 4.5:1). */
  fondo: string;
  texto: string;
}

const GRIS: Omit<PresentacionEstado, 'etiqueta'> = { punto: '#94A3B8', fondo: '#E2E8F0', texto: '#334155' };

export const PRESENTACION_ESTADO: Record<EstadoModulo, PresentacionEstado> = {
  produccion: { etiqueta: 'Producción', punto: '#16A34A', fondo: '#DCFCE7', texto: '#166534' },
  staging: { etiqueta: 'Staging', punto: '#D97706', fondo: '#FEF3C7', texto: '#92400E' },
  en_desarrollo: { etiqueta: 'En desarrollo', ...GRIS },
  propuesto: { etiqueta: 'Propuesto', ...GRIS },
  deprecado: { etiqueta: 'Deprecado', punto: '#DC2626', fondo: '#FEE2E2', texto: '#991B1B' },
  retirado: { etiqueta: 'Retirado', ...GRIS },
};

export const ETIQUETA_RIESGO: Record<Modulo['riesgo'], string> = { bajo: 'riesgo bajo', medio: 'riesgo medio', alto: 'riesgo alto' };

export interface Resumen {
  produccion: number;
  staging: number;
  desarrollo: number;
}

/** Cuántos módulos del usuario hay en cada etapa (desarrollo incluye los propuestos). */
export function resumenEstados(modulos: Modulo[]): Resumen {
  const r: Resumen = { produccion: 0, staging: 0, desarrollo: 0 };
  for (const m of modulos) {
    if (m.estado === 'produccion') r.produccion++;
    else if (m.estado === 'staging') r.staging++;
    else if (m.estado === 'en_desarrollo' || m.estado === 'propuesto') r.desarrollo++;
  }
  return r;
}

/** Ordena para el bento: primero producción, después staging y el resto; dentro de cada grupo, el orden del menú. */
export function ordenInicio(modulos: Modulo[]): Modulo[] {
  const peso = (m: Modulo) => (m.estado === 'produccion' ? 0 : m.estado === 'staging' ? 1 : 2);
  return modulos.map((m, i) => ({ m, i })).sort((a, b) => peso(a.m) - peso(b.m) || a.i - b.i).map((x) => x.m);
}

/** Primer nombre para el saludo; si no hay nombre, la parte local del email. */
export function primerNombre(nombre: string | null, email: string | null): string {
  const n = nombre?.trim().split(/\s+/)[0];
  if (n) return n;
  return email?.split('@')[0] ?? '';
}
