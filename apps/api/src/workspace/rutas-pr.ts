// I5-3a (ADR 0021): el PR de un workspace lo abre la PERSONA, no el bot.
// El agente empuja la rama con el token de la App (ADR 0020); acá la persona autoriza a la App a
// actuar en su nombre (user access token de GitHub App, OAuth), la plataforma comprueba que la
// cuenta de GitHub sea la asociada en roles, abre el PR y revoca el token al instante: no se guarda.
import { randomBytes } from 'node:crypto';
import { repoParaWorkspace, type ModuloResumen } from '@plataforma/contracts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { ProveedorRoles } from '../auth/roles.js';
import { enviarProblema } from '../http/problema.js';
import { MOTIVO_SIN_ACCESO, puedeEditar } from './rutas-studio.js';

export const COOKIE_PR = 'plat_pr';
const VIDA_TX_S = 600;
const RUTA_CALLBACK = '/workspaces/pr/callback';

export interface OpcionesPr {
  registry: readonly ModuloResumen[];
  roles: ProveedorRoles;
  /** GitHub App del workspace: Client ID y client secret (solo para el flujo de usuario). */
  clientId: string;
  clientSecret: string;
  org: string;
  urlPublica: string;
  cookiesSeguras: boolean;
  fetchFn?: typeof fetch;
  /** Base de github.com (OAuth) y de la API REST; se cambian en tests. */
  githubWeb?: string;
  githubApi?: string;
}

// Las ramas de workspace se llaman ws/<algo>: así nunca es main ni una rama de otro flujo.
const rama = z
  .string()
  .regex(/^ws\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/, 'la rama debe empezar con ws/')
  .max(100)
  .refine((r) => !r.includes('..') && !r.endsWith('.lock'), 'rama inválida');

const pedido = z
  .object({
    modulo: z.string().regex(/^[a-z][a-z0-9-]{2,40}$/),
    rama,
    titulo: z.string().trim().min(5).max(120),
    descripcion: z.string().max(1500).default(''),
    /** GOB-06: cuánto del cambio hizo la IA. La herramienta la fija la plataforma (el Studio usa Claude Code). */
    alcanceIa: z.enum(['todo', 'parcial']).default('todo'),
  })
  .strict();

const transaccion = pedido.extend({ state: z.string().min(20), sub: z.string().min(1), repo: z.string().min(1) });
type Transaccion = z.infer<typeof transaccion>;

export function registrarRutasPr(app: FastifyInstance, o: OpcionesPr): void {
  const f = o.fetchFn ?? fetch;
  const web = o.githubWeb ?? 'https://github.com';
  const api = o.githubApi ?? 'https://api.github.com';
  const redirectUri = new URL(RUTA_CALLBACK, o.urlPublica).toString();
  const cookieBase = { httpOnly: true, sameSite: 'lax' as const, secure: o.cookiesSeguras, signed: true, path: '/workspaces/pr' };

  // POST (no GET): con la cookie SameSite=Lax, otro sitio no puede disparar un PR a nombre de alguien.
  app.post('/workspaces/pr', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    if (!req.usuario) return enviarProblema(req, reply, 401, 'No autenticado');
    const p = pedido.safeParse(req.body);
    if (!p.success) return enviarProblema(req, reply, 400, p.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));

    const roles = await o.roles.obtenerRoles(req.usuario);
    if (!roles.plataforma.includes('creador')) return enviarProblema(req, reply, 403, 'Hace falta el rol creador');
    if (!roles.github) return enviarProblema(req, reply, 403, 'Tu usuario no tiene una cuenta de GitHub asociada');
    if (!puedeEditar(roles, p.data.modulo)) return enviarProblema(req, reply, 403, MOTIVO_SIN_ACCESO);
    const destino = repoParaWorkspace(o.registry, p.data.modulo);
    if (!destino.ok) return enviarProblema(req, reply, 422, destino.motivo);

    const tx: Transaccion = { ...p.data, repo: destino.repo, sub: req.usuario.sub, state: randomBytes(24).toString('base64url') };
    reply.setCookie(COOKIE_PR, JSON.stringify(tx), { ...cookieBase, maxAge: VIDA_TX_S });
    const url = new URL('/login/oauth/authorize', web);
    url.search = new URLSearchParams({ client_id: o.clientId, redirect_uri: redirectUri, state: tx.state, login: roles.github }).toString();
    return { url: url.toString() };
  });

  app.get(RUTA_CALLBACK, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    reply.clearCookie(COOKIE_PR, { path: '/workspaces/pr' });
    if (!req.usuario) return enviarProblema(req, reply, 401, 'No autenticado');

    const crudo = leerCookieFirmada(req, COOKIE_PR);
    const tx = crudo ? transaccion.safeParse(parsearJson(crudo)) : null;
    const q = req.query as Record<string, unknown>;
    if (!tx?.success || q.state !== tx.data.state || tx.data.sub !== req.usuario.sub) {
      return enviarProblema(req, reply, 400, 'Pedido de PR inválido o vencido; volvé a intentarlo');
    }
    if (typeof q.error === 'string' || typeof q.code !== 'string') {
      return enviarProblema(req, reply, 401, 'La autorización en GitHub fue cancelada');
    }

    // Se vuelve a leer: si le sacaron el rol o cambió la cuenta asociada mientras tanto, no sigue.
    const roles = await o.roles.obtenerRoles(req.usuario);
    if (!roles.plataforma.includes('creador') || !roles.github || !puedeEditar(roles, tx.data.modulo)) {
      return enviarProblema(req, reply, 403, 'Sin permiso para abrir PRs');
    }
    const destino = repoParaWorkspace(o.registry, tx.data.modulo);
    if (!destino.ok || destino.repo !== tx.data.repo) return enviarProblema(req, reply, 422, 'El módulo ya no admite cambios');

    const token = await canjearCodigo(q.code);
    if (!token) return enviarProblema(req, reply, 502, 'GitHub no entregó la autorización');
    try {
      const yo = await gh<{ login?: string }>('GET', '/user', token);
      if (!yo.ok || yo.json.login?.toLowerCase() !== roles.github.toLowerCase()) {
        req.log.warn({ sub: req.usuario.sub }, 'cuenta de GitHub distinta de la asociada');
        return enviarProblema(req, reply, 403, `Autorizaste con otra cuenta de GitHub; usá ${roles.github}`);
      }
      const pr = await gh<{ html_url?: string; number?: number }>('POST', `/repos/${o.org}/${tx.data.repo}/pulls`, token, {
        title: tx.data.titulo,
        head: tx.data.rama,
        base: 'main',
        body: cuerpoPr(tx.data),
      });
      if (!pr.ok) {
        req.log.warn({ status: pr.status, repo: tx.data.repo }, 'GitHub rechazó el PR');
        return enviarProblema(req, reply, pr.status === 422 ? 409 : 502, 'GitHub no aceptó el PR (¿la rama existe y no tiene ya uno abierto?)');
      }
      const esperado = `https://github.com/${o.org}/${tx.data.repo}/pull/`;
      if (!pr.json.html_url?.startsWith(esperado)) return enviarProblema(req, reply, 502, 'Respuesta inesperada de GitHub');
      req.log.info({ sub: req.usuario.sub, repo: tx.data.repo, pr: pr.json.number }, 'PR abierto a nombre de la persona');
      return reply.redirect(pr.json.html_url, 302);
    } finally {
      await revocar(token).catch((err: unknown) =>
        req.log.error({ err: err instanceof Error ? err.message : 'error' }, 'no se pudo revocar el token de usuario'),
      );
    }
  });

  async function canjearCodigo(code: string): Promise<string | null> {
    const res = await f(new URL('/login/oauth/access_token', web), {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: o.clientId, client_secret: o.clientSecret, code, redirect_uri: redirectUri }),
    });
    if (!res.ok) return null;
    const j = (await res.json().catch(() => ({}))) as { access_token?: unknown };
    return typeof j.access_token === 'string' && j.access_token.length > 0 ? j.access_token : null;
  }

  async function gh<T>(metodo: string, ruta: string, token: string, cuerpo?: unknown): Promise<{ ok: boolean; status: number; json: T }> {
    const res = await f(`${api}${ruta}`, {
      method: metodo,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
    });
    return { ok: res.ok, status: res.status, json: (await res.json().catch(() => ({}))) as T };
  }

  async function revocar(token: string): Promise<void> {
    const basic = Buffer.from(`${o.clientId}:${o.clientSecret}`).toString('base64');
    const res = await f(`${api}/applications/${o.clientId}/token`, {
      method: 'DELETE',
      headers: { accept: 'application/vnd.github+json', authorization: `Basic ${basic}`, 'content-type': 'application/json' },
      body: JSON.stringify({ access_token: token }),
    });
    if (res.status !== 204) throw new Error(`revocación → ${res.status}`);
  }
}

/**
 * Sin datos personales: los repos del MVP son públicos (P7). La autoría la da GitHub.
 * La declaración de IA (GOB-06) va PRIMERO: policy-check lee la primera sección "Asistencia de IA",
 * así que un texto de la persona no puede reemplazar la que pone la plataforma.
 */
export function cuerpoPr(tx: Pick<Transaccion, 'modulo' | 'rama' | 'descripcion' | 'alcanceIa'>): string {
  const ia = `## Asistencia de IA\n\n- Herramienta: claude-code\n- Alcance: ${tx.alcanceIa}`;
  const descripcion = tx.descripcion.trim() ? `\n\n## Descripción\n\n${tx.descripcion.trim()}` : '';
  const pie = `\n\n---\nAbierto desde el Studio de la plataforma · módulo \`${tx.modulo}\` · rama \`${tx.rama}\`.`;
  return `${ia}${descripcion}${pie}`;
}

function leerCookieFirmada(req: FastifyRequest, nombre: string): string | null {
  const valor = req.cookies[nombre];
  if (!valor) return null;
  const r = req.unsignCookie(valor);
  return r.valid && r.value ? r.value : null;
}

function parsearJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

/** Sin la App de workspace configurada, el flujo responde 503 (igual que el login sin OIDC). */
export function registrarPrDeshabilitado(app: FastifyInstance): void {
  const noDisponible = async (req: FastifyRequest, reply: FastifyReply) =>
    enviarProblema(req, reply, 503, 'Apertura de PRs no configurada (falta la GitHub App del workspace)');
  app.post('/workspaces/pr', noDisponible);
  app.get(RUTA_CALLBACK, noDisponible);
}
