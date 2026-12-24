// ADR 0034 (reemplaza al flujo de ADR 0021): el PR de un workspace lo abre la GitHub App de la plataforma.
// Quien desarrolla no necesita cuenta de GitHub: la plataforma registra quién lo pidió (su identificador
// interno) en el cuerpo del PR y en el log. El agente ya empujó la rama ws/<autor> con el token de la App
// (ADR 0020). Como el autor del PR es el bot, cualquier revisor de Sistemas puede aprobarlo.
import { repoParaWorkspace, type ModuloResumen } from '@plataforma/contracts';
import { ErrorGitHub, type ClienteGitHub } from '@plataforma/github';
import { ramaWorkspace } from '@plataforma/workspaces';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { autorDe, type ProveedorRoles } from '../auth/roles.js';
import { enviarProblema } from '../http/problema.js';
import { MOTIVO_SIN_ACCESO, puedeEditar } from './rutas-studio.js';

export interface OpcionesPr {
  registry: readonly ModuloResumen[];
  roles: ProveedorRoles;
  org: string;
  /** Cliente de GitHub con el token de la App del workspace acotado al repo del módulo (PR: escritura). */
  gh: (repo: string) => ClienteGitHub;
}

// Las ramas de workspace se llaman ws/<autor>: así nunca es main ni una rama de otro flujo.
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
type Pedido = z.infer<typeof pedido>;

export function registrarRutasPr(app: FastifyInstance, o: OpcionesPr): void {
  // POST: con la cookie de sesión SameSite=Lax, otro sitio no puede pedir un PR a nombre de alguien.
  app.post('/workspaces/pr', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    if (!req.usuario) return enviarProblema(req, reply, 401, 'No autenticado');
    const p = pedido.safeParse(req.body);
    if (!p.success) return enviarProblema(req, reply, 400, p.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));

    const roles = await o.roles.obtenerRoles(req.usuario);
    if (!roles.plataforma.includes('creador')) return enviarProblema(req, reply, 403, 'Hace falta el rol creador');
    const autor = autorDe(roles);
    if (!autor) return enviarProblema(req, reply, 403, 'Tu usuario no tiene un identificador asociado en la plataforma');
    if (!puedeEditar(roles, p.data.modulo)) return enviarProblema(req, reply, 403, MOTIVO_SIN_ACCESO);
    // El cuerpo del PR dice quién lo pidió: solo puede ser la rama de trabajo de esa persona.
    if (p.data.rama !== ramaWorkspace(autor)) {
      return enviarProblema(req, reply, 403, `Solo podés pedir revisión de tu rama de trabajo (${ramaWorkspace(autor)})`);
    }
    const destino = repoParaWorkspace(o.registry, p.data.modulo);
    if (!destino.ok) return enviarProblema(req, reply, 422, destino.motivo);

    const base = `/repos/${o.org}/${destino.repo}`;
    const gh = o.gh(destino.repo);
    try {
      if (!(await gh.buscar(`${base}/git/ref/heads/${p.data.rama}`))) {
        return enviarProblema(req, reply, 409, 'Tu rama todavía no tiene cambios en GitHub: pedile a la IA que guarde y suba los cambios');
      }
      const pr = await gh.pedir<{ html_url?: string; number?: number }>('POST', `${base}/pulls`, {
        title: p.data.titulo,
        head: p.data.rama,
        base: 'main',
        body: cuerpoPr({ ...p.data, autor }),
      });
      const esperado = `https://github.com/${o.org}/${destino.repo}/pull/`;
      if (!pr.html_url?.startsWith(esperado) || typeof pr.number !== 'number') return enviarProblema(req, reply, 502, 'Respuesta inesperada de GitHub');
      req.log.info({ sub: req.usuario.sub, autor, repo: destino.repo, pr: pr.number }, 'PR abierto por la plataforma');
      return reply.code(201).send({ url: pr.html_url, numero: pr.number });
    } catch (err) {
      if (err instanceof ErrorGitHub && err.status === 422) {
        return enviarProblema(req, reply, 409, 'GitHub no aceptó el PR: puede que ya haya uno abierto para tu rama o que no tenga cambios nuevos');
      }
      req.log.warn({ err: err instanceof ErrorGitHub ? `${err.status} ${err.ruta}` : 'error', repo: destino.repo }, 'no se pudo abrir el PR');
      return enviarProblema(req, reply, 502, 'GitHub no respondió; probá de nuevo en unos minutos');
    }
  });
}

/**
 * Sin datos personales (repos públicos del MVP, P7): quien lo pidió va con su identificador interno.
 * La declaración de IA (GOB-06) va PRIMERO: policy-check lee la primera sección "Asistencia de IA",
 * así que un texto de la persona no puede reemplazar la que pone la plataforma.
 */
export function cuerpoPr(p: Pick<Pedido, 'modulo' | 'rama' | 'descripcion' | 'alcanceIa'> & { autor: string }): string {
  const ia = `## Asistencia de IA\n\n- Herramienta: claude-code\n- Alcance: ${p.alcanceIa}`;
  const pedidoPor = `\n\n## Pedido\n\n- Pedido por: \`${p.autor}\` (identificador en la plataforma, ADR 0034)\n- Módulo: \`${p.modulo}\` · rama \`${p.rama}\``;
  const descripcion = p.descripcion.trim() ? `\n\n## Descripción\n\n${p.descripcion.trim()}` : '';
  const pie = '\n\n---\nAbierto por la plataforma desde el Studio. Lo revisa y aprueba Sistemas.';
  return `${ia}${pedidoPor}${descripcion}${pie}`;
}

/** Sin la App de workspace configurada, el pedido de PR responde 503. */
export function registrarPrDeshabilitado(app: FastifyInstance): void {
  app.post('/workspaces/pr', async (req: FastifyRequest, reply: FastifyReply) =>
    enviarProblema(req, reply, 503, 'Apertura de PRs no configurada (falta la GitHub App del workspace)'),
  );
}
