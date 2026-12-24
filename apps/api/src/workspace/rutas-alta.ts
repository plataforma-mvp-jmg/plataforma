// ADR 0028: alta de un módulo nuevo desde el Studio. La persona completa un formulario; la plataforma
// arma registry/<id>.yaml, lo valida con el mismo esquema que la CI y abre un PR en `plataforma`
// (rama alta/<id>). Sistemas lo revisa y, al mergearlo, el aprovisionador crea el repo del módulo.
// El PR lo abre la App del workspace (los creadores no tienen escritura en `plataforma`); quién lo
// pidió queda en el cuerpo, escrito por la plataforma desde los roles, no por la persona.
import { esquemaModulo, type ModuloRegistry } from '@plataforma/contracts';
import { ErrorGitHub, type ClienteGitHub } from '@plataforma/github';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { stringify } from 'yaml';
import { z } from 'zod';
import { autorDe, type ProveedorRoles } from '../auth/roles.js';
import { enviarProblema } from '../http/problema.js';

export interface OpcionesAlta {
  roles: ProveedorRoles;
  /** Registry actual (se relee en cada pedido). */
  registry: () => ModuloRegistry[];
  /** Cliente de GitHub con un token acotado al repo `plataforma` (contents y pull_requests). */
  gh: ClienteGitHub;
  org: string;
  /** Repo donde vive el registry. */
  repo?: string;
}

/** Empresas del grupo (MVP). */
export const EMPRESAS = ['corretaje', 'acopio', 'insumos'] as const;
const loginGitHub = z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, 'usuario de GitHub inválido');
const rolModulo = z.string().regex(/^[a-z][a-z0-9_-]{1,40}$/, 'rol inválido: minúsculas, números, - y _');
const texto = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((v) => !/[\r\n]/.test(v), 'una sola línea');

export const pedidoAlta = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{2,40}$/, 'solo minúsculas, números y guiones; empieza con letra'),
    nombre: texto(60),
    objetivo: z.string().trim().min(10).max(400),
    area: texto(40),
    empresas: z.array(z.enum(EMPRESAS)).min(1),
    productOwner: loginGitHub,
    riesgo: z.enum(['bajo', 'medio', 'alto']),
    criticidad: z.enum(['baja', 'media', 'alta']),
    clasificacion: z.enum(['publica', 'interna', 'confidencial', 'restringida']),
    datosPersonales: z.boolean(),
    sox: z.boolean(),
    justificacionSox: texto(200),
    seccion: texto(40),
    // ADR 0032: pares de roles que una misma persona no puede tener (p. ej. quien carga y quien aprueba).
    rolesIncompatibles: z.array(z.tuple([rolModulo, rolModulo])).max(20).default([]),
  })
  .strict();
export type PedidoAlta = z.infer<typeof pedidoAlta>;

/** La versión de plantilla más nueva que ya usa algún módulo (la homologada vigente). */
export function plantillaVigente(registry: readonly ModuloRegistry[]): string | null {
  const versiones = registry
    .map((m) => /^plantilla-modulo@(\d+)\.(\d+)\.(\d+)$/.exec(m.plantilla))
    .filter((v): v is RegExpExecArray => v !== null)
    .map((v) => [Number(v[1]), Number(v[2]), Number(v[3])] as const)
    .sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2]);
  const v = versiones[0];
  return v ? `plantilla-modulo@${v[0]}.${v[1]}.${v[2]}` : null;
}

/** Arma la entrada del registry. El responsable técnico es quien lo pide; el estado arranca en "propuesto". */
export function moduloDesdePedido(p: PedidoAlta, solicitante: string, plantilla: string): ModuloRegistry {
  return {
    id: p.id,
    nombre: p.nombre,
    objetivo: p.objetivo.replace(/\s+/g, ' '),
    area: p.area,
    empresas: [...new Set(p.empresas)],
    duenos: { product_owner: p.productOwner, responsable_tecnico: solicitante },
    repo: `modulo-${p.id}`,
    plantilla,
    estado: 'propuesto',
    riesgo: p.riesgo,
    criticidad: p.criticidad,
    sox: { en_alcance: p.sox, justificacion: p.justificacionSox },
    datos: { clasificacion: p.clasificacion, datos_personales: p.datosPersonales },
    agente: { habilitado: false },
    menu: { seccion: p.seccion, orden: 100 },
    ...(p.rolesIncompatibles.length > 0 ? { roles_incompatibles: p.rolesIncompatibles.map(([a, b]): [string, string] => [a, b]) } : {}),
  };
}

export function yamlModulo(m: ModuloRegistry): string {
  return `# Alta pedida desde el Studio (ADR 0028). Validado por registry.schema en la CI. Cambios solo por PR.\n${stringify(m, { lineWidth: 0 })}`;
}

/** Sin datos personales (repos públicos, P7): el solicitante va por su usuario de GitHub. */
export function cuerpoAlta(m: ModuloRegistry, solicitante: string): string {
  return [
    '## Asistencia de IA',
    '',
    '- Herramienta: ninguna',
    '',
    '## Alta de módulo',
    '',
    `Pedido desde el Studio de la plataforma por **${solicitante}** (cuenta asociada en roles).`,
    '',
    `- Módulo: \`${m.id}\` — ${m.nombre}`,
    `- Área: ${m.area} · empresas: ${m.empresas.join(', ')}`,
    `- Riesgo: ${m.riesgo} · criticidad: ${m.criticidad} · SOX: ${m.sox.en_alcance ? 'sí' : 'no'}`,
    `- Datos: ${m.datos.clasificacion}${m.datos.datos_personales ? ', con datos personales' : ''}`,
    `- Product Owner: ${m.duenos.product_owner} · responsable técnico: ${m.duenos.responsable_tecnico}`,
    ...(m.roles_incompatibles?.length
      ? [`- Roles incompatibles (ADR 0032): ${m.roles_incompatibles.map(([a, b]) => `${a} + ${b}`).join(', ')}`]
      : []),
    '',
    'Al mergear, el aprovisionador crea `' + m.repo + '` desde `' + m.plantilla + '`.',
    'Revisar: que el riesgo y la clasificación de datos sean correctos y que no exista ya un módulo que resuelva lo mismo.',
  ].join('\n');
}

export function registrarAlta(app: FastifyInstance, o: OpcionesAlta): void {
  const repo = o.repo ?? 'plataforma';
  const base = `/repos/${o.org}/${repo}`;

  app.post('/studio/altas', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    if (!req.usuario) return enviarProblema(req, reply, 401, 'No autenticado');
    const roles = await o.roles.obtenerRoles(req.usuario);
    if (!roles.plataforma.includes('creador')) return enviarProblema(req, reply, 403, 'Hace falta el rol creador');
    const solicitante = autorDe(roles);
    if (!solicitante) return enviarProblema(req, reply, 403, 'Tu usuario no tiene un identificador asociado en la plataforma');

    const p = pedidoAlta.safeParse(req.body);
    if (!p.success) return enviarProblema(req, reply, 400, p.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));

    const registry = o.registry();
    if (registry.some((m) => m.id === p.data.id)) return enviarProblema(req, reply, 409, `Ya existe un módulo con el id ${p.data.id}`);
    const plantilla = plantillaVigente(registry);
    if (!plantilla) return enviarProblema(req, reply, 503, 'No hay una plantilla homologada en el registry');

    const modulo = moduloDesdePedido(p.data, solicitante, plantilla);
    const valido = esquemaModulo.safeParse(modulo);
    if (!valido.success) return enviarProblema(req, reply, 422, valido.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));

    const rama = `alta/${modulo.id}`;
    const archivo = `registry/${modulo.id}.yaml`;
    let ramaCreada = false;
    try {
      // main puede tener un alta más nueva que el registry local, y puede haber un pedido en curso.
      if (await o.gh.buscar(`${base}/contents/${archivo}?ref=main`)) return enviarProblema(req, reply, 409, `Ya existe un módulo con el id ${modulo.id}`);
      if (await o.gh.buscar(`${base}/git/ref/heads/${rama}`)) return enviarProblema(req, reply, 409, `Ya hay un pedido de alta en curso para ${modulo.id}`);

      const main = await o.gh.pedir<{ object: { sha: string } }>('GET', `${base}/git/ref/heads/main`);
      await o.gh.pedir('POST', `${base}/git/refs`, { ref: `refs/heads/${rama}`, sha: main.object.sha });
      ramaCreada = true;
      await o.gh.pedir('PUT', `${base}/contents/${archivo}`, {
        message: `feat(registry): alta de ${modulo.id}`,
        content: Buffer.from(yamlModulo(modulo), 'utf8').toString('base64'),
        branch: rama,
      });
      const pr = await o.gh.pedir<{ html_url: string; number: number }>('POST', `${base}/pulls`, {
        title: `feat(registry): alta de ${modulo.id}`,
        head: rama,
        base: 'main',
        body: cuerpoAlta(modulo, solicitante),
      });
      if (!pr.html_url.startsWith(`https://github.com/${o.org}/${repo}/pull/`)) return enviarProblema(req, reply, 502, 'Respuesta inesperada de GitHub');
      req.log.info({ sub: req.usuario.sub, modulo: modulo.id, pr: pr.number }, 'alta de módulo pedida');
      return reply.code(201).send({ url: pr.html_url, numero: pr.number });
    } catch (err) {
      req.log.warn({ err: err instanceof ErrorGitHub ? `${err.status} ${err.ruta}` : 'error', modulo: modulo.id }, 'no se pudo abrir el alta');
      // Sin PR, la rama quedaría bloqueando un reintento: se borra (si falla, se informa en el log).
      if (ramaCreada) {
        await o.gh
          .pedir('DELETE', `${base}/git/refs/heads/${rama}`)
          .catch(() => req.log.warn({ modulo: modulo.id }, 'quedó la rama del alta sin PR; borrarla a mano'));
      }
      return enviarProblema(req, reply, 502, 'GitHub no aceptó el pedido de alta; probá de nuevo en unos minutos');
    }
  });
}

export function registrarAltaDeshabilitada(app: FastifyInstance): void {
  app.post('/studio/altas', async (req: FastifyRequest, reply: FastifyReply) =>
    enviarProblema(req, reply, 503, 'Alta de módulos no configurada (falta la GitHub App del workspace)'),
  );
}
