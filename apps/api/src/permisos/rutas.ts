// ADR 0032: vista de permisos de solo lectura. Muestra quién tiene qué rol en cada módulo y marca los
// pares incompatibles. No asigna nada: la fuente sigue siendo el proveedor de roles (hoy el YAML local,
// en la versión corporativa los grupos plat-* de Google Workspace).
import type { FastifyInstance } from 'fastify';
import { conflictosDeSegregacion, type ProveedorRoles, type RolesUsuario } from '../auth/roles.js';
import { enviarProblema } from '../http/problema.js';
import type { ModuloRegistry } from '../registry/registry.js';

export interface AsignacionModulo {
  email: string;
  roles: string[];
  /** Pares incompatibles que tiene esta persona en este módulo. Con alguno, la plataforma le quita los roles. */
  conflictos: [string, string][];
}

export interface PermisosModulo {
  id: string;
  nombre: string;
  area: string;
  riesgo: ModuloRegistry['riesgo'];
  sox: boolean;
  productOwner: string;
  rolesIncompatibles: [string, string][];
  asignaciones: AsignacionModulo[];
}

export interface VistaPermisos {
  /** `todos`: admin_plataforma o auditor. `propios`: solo los módulos donde la persona es PO. */
  alcance: 'todos' | 'propios';
  modulos: PermisosModulo[];
  /** Asignaciones a módulos que no están en el registry (o están retirados): conviene limpiarlas. */
  huerfanas: { email: string; modulo: string; roles: string[] }[];
}

/** Arma la vista. Pura: se testea sin HTTP. */
export function armarVista(
  registry: readonly ModuloRegistry[],
  asignaciones: readonly { email: string; roles: RolesUsuario }[],
  alcance: VistaPermisos['alcance'],
  visibles: (m: ModuloRegistry) => boolean,
): VistaPermisos {
  const vigentes = registry.filter((m) => m.estado !== 'retirado');
  const ids = new Set(vigentes.map((m) => m.id));
  const modulos = vigentes
    .filter(visibles)
    .map((m): PermisosModulo => {
      const filas = asignaciones
        .filter((a) => (a.roles.modulos[m.id]?.length ?? 0) > 0)
        .map((a) => {
          const suyos = a.roles.modulos[m.id] ?? [];
          return {
            email: a.email,
            roles: [...suyos].sort(),
            conflictos: conflictosDeSegregacion({ [m.id]: suyos }, [m]).map((c) => c.par),
          };
        })
        .sort((x, y) => x.email.localeCompare(y.email));
      return {
        id: m.id,
        nombre: m.nombre,
        area: m.area,
        riesgo: m.riesgo,
        sox: m.sox.en_alcance,
        productOwner: m.duenos.product_owner,
        rolesIncompatibles: (m.roles_incompatibles ?? []).map(([a, b]): [string, string] => [a, b]),
        asignaciones: filas,
      };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const huerfanas =
    alcance === 'todos'
      ? asignaciones
          .flatMap((a) => Object.entries(a.roles.modulos).map(([modulo, roles]) => ({ email: a.email, modulo, roles: [...roles] })))
          .filter((h) => h.roles.length > 0 && !ids.has(h.modulo))
          .sort((x, y) => x.modulo.localeCompare(y.modulo) || x.email.localeCompare(y.email))
      : [];
  return { alcance, modulos, huerfanas };
}

export interface OpcionesPermisos {
  roles: ProveedorRoles;
  registry: () => readonly ModuloRegistry[];
}

export function registrarPermisos(app: FastifyInstance, o: OpcionesPermisos): void {
  app.get('/api/v1/permisos', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    if (!req.usuario) return enviarProblema(req, reply, 401, 'No autenticado');
    const r = await o.roles.obtenerRoles(req.usuario);
    const todos = r.plataforma.includes('admin_plataforma') || r.plataforma.includes('auditor');
    const github = r.github?.toLowerCase();
    const registry = o.registry();
    const esPo = (m: ModuloRegistry) => github !== undefined && m.duenos.product_owner.toLowerCase() === github;
    if (!todos && !registry.some((m) => m.estado !== 'retirado' && esPo(m))) {
      return enviarProblema(req, reply, 403, 'La vista de permisos es para admin_plataforma, auditor o el PO del módulo');
    }
    if (!o.roles.listar) return enviarProblema(req, reply, 503, 'El proveedor de roles no permite listar asignaciones');
    // Queda en el log quién consultó (sin emails): la vista expone asignaciones de otras personas.
    req.log.info({ sub: req.usuario.sub, alcance: todos ? 'todos' : 'propios' }, 'vista de permisos consultada');
    return armarVista(registry, await o.roles.listar(), todos ? 'todos' : 'propios', todos ? () => true : esPo);
  });
}
