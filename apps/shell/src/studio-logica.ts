// Lógica pura del Studio (testeable sin navegador).
import type { ModuloStudio, Usuario } from './api.js';

/** Solo los creadores ven el Studio (la API igual lo exige en cada pedido). */
export const esCreador = (u: Usuario) => u.roles?.plataforma.includes('creador') ?? false;

export type EstadoWs = 'sin-workspace' | 'detenido' | 'funcionando';

export function estadoWorkspace(m: ModuloStudio): EstadoWs {
  if (!m.workspace) return 'sin-workspace';
  return m.workspace.corriendo ? 'funcionando' : 'detenido';
}

export const ETIQUETA_ESTADO: Record<EstadoWs, { texto: string; color: string }> = {
  'sin-workspace': { texto: 'Sin workspace', color: 'gray' },
  detenido: { texto: 'Detenido', color: 'yellow' },
  funcionando: { texto: 'Funcionando', color: 'green' },
};

/** Mismas reglas que la API (5 a 120 caracteres de título, 1500 de descripción). */
export function validarPr(titulo: string, descripcion: string): string | null {
  const t = titulo.trim();
  if (t.length < 5) return 'El título necesita al menos 5 caracteres.';
  if (t.length > 120) return 'El título puede tener hasta 120 caracteres.';
  if (descripcion.length > 1500) return 'La descripción puede tener hasta 1500 caracteres.';
  return null;
}
