// Lógica pura de la vista de permisos (ADR 0032), testeable sin navegador.
import type { PermisosModulo, Usuario, VistaPermisos } from './api.js';

/** Ven la entrada "Permisos" en el menú: admin_plataforma y auditor. Un PO entra por /?vista=permisos. */
export const veTodosLosPermisos = (u: Usuario) =>
  (u.roles?.plataforma ?? []).some((r) => r === 'admin_plataforma' || r === 'auditor');

/** Filtra por texto en el nombre o id del módulo, en el email o en un rol. Sin texto, devuelve todo. */
export function filtrarPermisos(modulos: PermisosModulo[], texto: string): PermisosModulo[] {
  const q = texto.trim().toLowerCase();
  if (!q) return modulos;
  return modulos
    .map((m) => {
      if (m.nombre.toLowerCase().includes(q) || m.id.includes(q)) return m;
      const asignaciones = m.asignaciones.filter((a) => a.email.toLowerCase().includes(q) || a.roles.some((r) => r.includes(q)));
      return asignaciones.length > 0 ? { ...m, asignaciones } : null;
    })
    .filter((m): m is PermisosModulo => m !== null);
}

/** Totales para el encabezado: módulos, asignaciones, conflictos y huérfanas. */
export function resumenPermisos(v: VistaPermisos) {
  const asignaciones = v.modulos.reduce((n, m) => n + m.asignaciones.length, 0);
  const conflictos = v.modulos.reduce((n, m) => n + m.asignaciones.filter((a) => a.conflictos.length > 0).length, 0);
  return { modulos: v.modulos.length, asignaciones, conflictos, huerfanas: v.huerfanas.length };
}

export const textoPar = ([a, b]: [string, string]) => `${a} + ${b}`;
