// I1-3: roles del usuario. P2: la plataforma solo conoce ProveedorRoles.
// MVP: YAML local fuera del repo. Fase 1.5: grupos plat-* de Google Workspace (ADR-081).
import { readFileSync, statSync } from 'node:fs';
import type { FastifyBaseLogger } from 'fastify';
import { parse } from 'yaml';
import { z } from 'zod';
import type { UsuarioSesion } from './sesiones.js';

export const ROLES_PLATAFORMA = ['admin_plataforma', 'creador', 'revisor', 'auditor', 'usuario'] as const;
export type RolPlataforma = (typeof ROLES_PLATAFORMA)[number];

export interface RolesUsuario {
  plataforma: RolPlataforma[];
  /** id de módulo → roles declarados en su manifiesto. */
  modulos: Record<string, string[]>;
  empresas: string[];
  /** Usuario de GitHub asociado: solo lo necesita quien entra a GitHub (Sistemas, PO). */
  github?: string;
  /**
   * ADR 0034: identificador interno de la persona en la plataforma (sin cuenta de GitHub). Es el autor de
   * sus commits y el que figura en el registry como responsable técnico. Sin alias, vale su cuenta de GitHub.
   */
  alias?: string;
  /**
   * ADR 0030: módulos donde la persona es responsable técnico según el registry (aprobado por Sistemas).
   * Da acceso de desarrollo en el Studio (workspace y PR), NO roles sobre los datos del módulo.
   */
  desarrollo?: string[];
}

export const SIN_ROLES: RolesUsuario = Object.freeze({ plataforma: [], modulos: {}, empresas: [] });

/** ADR 0034: cómo figura la persona como autora (alias interno o, si no tiene, su cuenta de GitHub). */
export function autorDe(r: Pick<RolesUsuario, 'alias' | 'github'>): string | undefined {
  return (r.alias ?? r.github)?.toLowerCase();
}

export interface ProveedorRoles {
  obtenerRoles(usuario: UsuarioSesion): Promise<RolesUsuario>;
  /**
   * ADR 0032: todas las asignaciones, para la vista de permisos (solo lectura). Opcional: un proveedor
   * que no puede enumerar usuarios (p. ej. un IdP sin API de directorio) simplemente no lo implementa.
   */
  listar?(): Promise<AsignacionUsuario[]>;
}

export interface AsignacionUsuario {
  email: string;
  roles: RolesUsuario;
}

/** Lo que la segregación necesita saber de cada módulo del registry (ADR 0032). */
export interface ModuloConIncompatibles {
  id: string;
  roles_incompatibles?: readonly (readonly [string, string])[] | undefined;
}

export interface ConflictoSegregacion {
  modulo: string;
  par: [string, string];
}

/** Pares incompatibles que tiene asignados una persona, por módulo. */
export function conflictosDeSegregacion(
  modulos: Record<string, string[]>,
  registry: readonly ModuloConIncompatibles[],
): ConflictoSegregacion[] {
  const conflictos: ConflictoSegregacion[] = [];
  for (const m of registry) {
    const suyos = modulos[m.id];
    if (!suyos?.length) continue;
    for (const [a, b] of m.roles_incompatibles ?? []) {
      if (suyos.includes(a) && suyos.includes(b)) conflictos.push({ modulo: m.id, par: [a, b] });
    }
  }
  return conflictos;
}

/**
 * ADR 0032: falla cerrado. Si alguien tiene dos roles incompatibles en un módulo, pierde TODOS sus roles en
 * ese módulo hasta que se corrija la asignación (quedarse con uno sería elegir por la persona).
 */
export function aplicarSegregacion(
  r: RolesUsuario,
  registry: readonly ModuloConIncompatibles[],
): { roles: RolesUsuario; conflictos: ConflictoSegregacion[] } {
  const conflictos = conflictosDeSegregacion(r.modulos, registry);
  if (conflictos.length === 0) return { roles: r, conflictos };
  const bloqueados = new Set(conflictos.map((c) => c.modulo));
  const modulos = Object.fromEntries(Object.entries(r.modulos).filter(([id]) => !bloqueados.has(id)));
  return { roles: { ...r, modulos }, conflictos };
}

/** Roles que van en un token según su audiencia: `plataforma` o `modulo:<id>`. */
export function rolesParaAudiencia(r: RolesUsuario, audiencia: string): string[] {
  if (audiencia === 'plataforma') return [...r.plataforma];
  const id = audiencia.startsWith('modulo:') ? audiencia.slice('modulo:'.length) : null;
  return id ? [...(r.modulos[id] ?? [])] : [];
}

const idModulo = z.string().regex(/^[a-z][a-z0-9-]{2,40}$/, 'id de módulo inválido');
const identificador = z.string().regex(/^[a-z][a-z0-9_-]{1,40}$/, 'identificador inválido');

export const esquemaArchivoRoles = z
  .object({
    version: z.literal(1),
    usuarios: z
      .array(
        z
          .object({
            email: z.email().transform((e) => e.toLowerCase()),
            plataforma: z.array(z.enum(ROLES_PLATAFORMA)).default([]),
            empresas: z.array(identificador).default([]),
            modulos: z.record(idModulo, z.array(identificador)).default({}),
            github: z
              .string()
              .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, 'usuario de GitHub inválido')
              .optional(),
            // ADR 0034: sin datos personales (repos públicos del MVP): un código interno, no el email.
            alias: z
              .string()
              .regex(/^[a-z][a-z0-9-]{1,38}$/, 'alias inválido: minúsculas, números y guiones; empieza con letra')
              .optional(),
          })
          .strict(),
      )
      .default([]),
  })
  .strict()
  .superRefine((a, ctx) => {
    const vistos = new Set<string>();
    const autores = new Set<string>();
    a.usuarios.forEach((u, i) => {
      if (vistos.has(u.email)) ctx.addIssue({ code: 'custom', path: ['usuarios', i, 'email'], message: 'email repetido' });
      vistos.add(u.email);
      // Un autor por persona: si dos emails compartieran cuenta o alias, la autoría sería ambigua.
      for (const [campo, valor] of [['github', u.github], ['alias', u.alias]] as const) {
        const v = valor?.toLowerCase();
        if (v && autores.has(v)) ctx.addIssue({ code: 'custom', path: ['usuarios', i, campo], message: `${campo} repetido o igual al de otra persona` });
      }
      const propios = new Set([u.github?.toLowerCase(), u.alias?.toLowerCase()].filter((v): v is string => Boolean(v)));
      for (const v of propios) autores.add(v);
    });
  });

export type ArchivoRoles = z.infer<typeof esquemaArchivoRoles>;

/** Parsea y valida el contenido del YAML. Lanza un error legible si no es válido. */
export function parsearRoles(texto: string): Map<string, RolesUsuario> {
  let datos: unknown;
  try {
    datos = parse(texto);
  } catch (err) {
    throw new Error(`YAML de roles mal formado: ${err instanceof Error ? err.message : 'error'}`, { cause: err });
  }
  const r = esquemaArchivoRoles.safeParse(datos);
  if (!r.success) {
    const detalle = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`YAML de roles inválido: ${detalle}`);
  }
  return new Map(
    r.data.usuarios.map((u) => [
      u.email,
      {
        plataforma: dedup(u.plataforma),
        modulos: u.modulos,
        empresas: dedup(u.empresas),
        ...(u.github ? { github: u.github } : {}),
        ...(u.alias ? { alias: u.alias } : {}),
      },
    ]),
  );
}

function dedup<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

/**
 * Lee el YAML al crearse (si es inválido, la API no arranca) y lo relee cuando cambia.
 * Si un cambio posterior es inválido, conserva la última versión válida y lo registra.
 */
export class ProveedorRolesYaml implements ProveedorRoles {
  private roles = new Map<string, RolesUsuario>();
  private mtimeMs = -1;

  constructor(
    private readonly ruta: string,
    private readonly log: Pick<FastifyBaseLogger, 'warn' | 'error' | 'info'>,
  ) {
    const mtime = this.mtimeActual();
    if (mtime === null) {
      log.warn({ ruta }, 'archivo de roles inexistente: ningún usuario tiene roles');
      return;
    }
    this.roles = parsearRoles(readFileSync(ruta, 'utf8'));
    this.mtimeMs = mtime;
    log.info({ ruta, usuarios: this.roles.size }, 'roles cargados');
  }

  async obtenerRoles(usuario: UsuarioSesion): Promise<RolesUsuario> {
    this.recargarSiCambio();
    if (!usuario.email) return SIN_ROLES;
    return this.roles.get(usuario.email.toLowerCase()) ?? SIN_ROLES;
  }

  async listar(): Promise<AsignacionUsuario[]> {
    this.recargarSiCambio();
    return [...this.roles.entries()].map(([email, roles]) => ({ email, roles }));
  }

  private recargarSiCambio(): void {
    const mtime = this.mtimeActual();
    if (mtime === null || mtime === this.mtimeMs) return;
    try {
      this.roles = parsearRoles(readFileSync(this.ruta, 'utf8'));
      this.log.info({ ruta: this.ruta, usuarios: this.roles.size }, 'roles recargados');
    } catch (err) {
      this.log.error({ err: err instanceof Error ? err.message : 'error' }, 'roles inválidos: se mantiene la versión anterior');
    }
    this.mtimeMs = mtime;
  }

  private mtimeActual(): number | null {
    try {
      return statSync(this.ruta).mtimeMs;
    } catch {
      return null;
    }
  }
}

/** Lo que el acceso de desarrollo necesita saber de cada módulo del registry. */
export interface ModuloConResponsable extends ModuloConIncompatibles {
  estado: string;
  duenos?: { responsable_tecnico?: string };
}

/**
 * ADR 0030: suma el acceso de desarrollo que surge del registry a los roles del proveedor.
 * Una persona con rol `creador` y cuenta de GitHub asociada puede trabajar en el Studio los módulos
 * donde figura como responsable técnico. El registry solo cambia por PR aprobado por Sistemas, así
 * que el alta aprobada ya es la autorización: no hace falta tocar el archivo de roles. Los roles
 * sobre los datos del módulo (lector, operador...) siguen asignándose aparte (segregación de funciones).
 *
 * ADR 0032: también aplica los pares de roles incompatibles que declara cada módulo en el registry.
 */
export class ProveedorRolesConRegistry implements ProveedorRoles {
  constructor(
    private readonly base: ProveedorRoles,
    private readonly registry: () => readonly ModuloConResponsable[],
    private readonly log?: Pick<FastifyBaseLogger, 'warn'>,
  ) {}

  async obtenerRoles(usuario: UsuarioSesion): Promise<RolesUsuario> {
    const { roles: r, conflictos } = aplicarSegregacion(await this.base.obtenerRoles(usuario), this.registry());
    if (conflictos.length > 0) {
      // Sin email en el log: alcanza con el módulo y el par para que Sistemas corrija la asignación.
      this.log?.warn({ conflictos }, 'roles incompatibles asignados: se quitan los roles de esos módulos');
    }
    const autor = autorDe(r);
    if (!autor || !r.plataforma.includes('creador')) return r;
    const ids = this.registry()
      .filter((m) => m.estado !== 'retirado' && m.duenos?.responsable_tecnico?.toLowerCase() === autor)
      .map((m) => m.id);
    return ids.length > 0 ? { ...r, desarrollo: ids } : r;
  }

  /** Asignaciones tal como están en la fuente, sin aplicar la segregación: la vista de permisos muestra los conflictos. */
  async listar(): Promise<AsignacionUsuario[]> {
    return this.base.listar ? this.base.listar() : [];
  }
}
