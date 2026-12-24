// Acceso del Shell a la API de la plataforma (mismo origen, cookie de sesión HttpOnly).

export interface Usuario {
  sub: string;
  email: string | null;
  nombre: string | null;
  roles?: { plataforma: string[] };
}

export type EstadoModulo = 'propuesto' | 'en_desarrollo' | 'staging' | 'produccion' | 'deprecado' | 'retirado';

export interface Modulo {
  id: string;
  nombre: string;
  seccion: string;
  url: string;
  area: string;
  estado: EstadoModulo;
  riesgo: 'bajo' | 'medio' | 'alto';
}

/** Módulo que la persona puede trabajar en el Studio (ADR 0024). */
export interface ModuloStudio {
  id: string;
  nombre: string;
  repo: string;
  riesgo: 'bajo' | 'medio' | 'alto';
  workspace: { corriendo: boolean; url: string } | null;
}

export interface PedidoPr {
  modulo: string;
  rama: string;
  titulo: string;
  descripcion: string;
  alcanceIa: 'todo' | 'parcial';
}

/** Pedido de alta de un módulo nuevo (ADR 0028). */
export interface PedidoAlta {
  id: string;
  nombre: string;
  objetivo: string;
  area: string;
  empresas: ('corretaje' | 'acopio' | 'insumos')[];
  productOwner: string;
  riesgo: 'bajo' | 'medio' | 'alto';
  criticidad: 'baja' | 'media' | 'alta';
  clasificacion: 'publica' | 'interna' | 'confidencial' | 'restringida';
  datosPersonales: boolean;
  sox: boolean;
  justificacionSox: string;
  seccion: string;
  /** Pares de roles que una misma persona no puede tener (ADR 0032). */
  rolesIncompatibles: [string, string][];
}

/** Vista de permisos de solo lectura (ADR 0032). */
export interface PermisosModulo {
  id: string;
  nombre: string;
  area: string;
  riesgo: 'bajo' | 'medio' | 'alto';
  sox: boolean;
  productOwner: string;
  rolesIncompatibles: [string, string][];
  asignaciones: { email: string; roles: string[]; conflictos: [string, string][] }[];
}

export interface VistaPermisos {
  alcance: 'todos' | 'propios';
  modulos: PermisosModulo[];
  huerfanas: { email: string; modulo: string; roles: string[] }[];
}

export class NoAutenticadoError extends Error {
  override readonly name = 'NoAutenticadoError';
}

/** Error de la API con el mensaje legible (Problem Details: title). */
export class ErrorApi extends Error {
  override readonly name = 'ErrorApi';
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

async function leer<T>(res: Response, url: string): Promise<T> {
  if (res.status === 401) throw new NoAutenticadoError();
  if (!res.ok) {
    const problema = (await res.json().catch(() => null)) as { title?: string } | null;
    throw new ErrorApi(problema?.title ?? `Error ${res.status} al consultar ${url}`);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const getJson = async <T>(f: Fetch, url: string) =>
  leer<T>(await f(url, { credentials: 'same-origin', headers: { accept: 'application/json' } }), url);

const postJson = async <T>(f: Fetch, url: string, cuerpo?: unknown) =>
  leer<T>(
    await f(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'application/json', ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
    }),
    url,
  );

export function crearApi(f: Fetch = (i, init) => fetch(i, init)) {
  return {
    usuario: () => getJson<Usuario>(f, '/auth/me'),
    modulos: async () => (await getJson<{ modulos: Modulo[] }>(f, '/api/v1/shell/modulos')).modulos,
    async cerrarSesion(): Promise<void> {
      await f('/auth/logout', { method: 'POST', credentials: 'same-origin' });
    },
    // Studio (ADR 0021/0024)
    workspaces: () => getJson<{ rama: string; modulos: ModuloStudio[] }>(f, '/workspaces'),
    abrirWorkspace: (modulo: string) => postJson<{ url: string }>(f, `/workspaces/${encodeURIComponent(modulo)}/abrir`),
    detenerWorkspace: (modulo: string) => postJson<undefined>(f, `/workspaces/${encodeURIComponent(modulo)}/detener`),
    /** ADR 0034: la plataforma abre el PR con su GitHub App y devuelve su dirección y número. */
    pedirPr: (p: PedidoPr) => postJson<{ url: string; numero: number }>(f, '/workspaces/pr', p),
    /** Abre el PR de alta en el registry; Sistemas lo revisa (ADR 0028). */
    pedirAlta: (p: PedidoAlta) => postJson<{ url: string; numero: number }>(f, '/studio/altas', p),
    /** Quién tiene qué rol en cada módulo, con los conflictos de segregación (ADR 0032). Solo lectura. */
    permisos: () => getJson<VistaPermisos>(f, '/api/v1/permisos'),
  };
}

export const URL_LOGIN = '/auth/login?returnTo=%2F';
