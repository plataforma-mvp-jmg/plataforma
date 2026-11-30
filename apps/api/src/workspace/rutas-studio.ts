// I5-3b (ADR 0024): el Studio en la API. Abre/detiene el workspace de la persona y le pasa el editor
// (code-server) a través de la plataforma: HTTP con reply-from y WebSockets con un manejador propio.
// Toda request exige sesión, rol creador, cuenta de GitHub asociada y que el workspace sea SUYO
// (el hash del nombre es el de su `sub`). Hacia la entrada de ADR 0022 va con el secreto compartido.
import { connect } from 'node:net';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import replyFrom from '@fastify/reply-from';
import { ErrorWorkspace, hashPersona, type EstadoWorkspace, type PedidoWorkspace } from '@plataforma/workspaces';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { COOKIE_SESION } from '../auth/rutas.js';
import type { ProveedorRoles } from '../auth/roles.js';
import type { AlmacenSesiones, UsuarioSesion } from '../auth/sesiones.js';
import { enviarProblema } from '../http/problema.js';

export interface GestorStudio {
  asegurar(p: PedidoWorkspace): Promise<EstadoWorkspace>;
  detener(sub: string, modulo: string): Promise<void>;
  estado(sub: string, modulo: string): Promise<EstadoWorkspace | null>;
}

export interface OpcionesStudio {
  gestor: GestorStudio;
  roles: ProveedorRoles;
  sesiones: AlmacenSesiones;
  /** Entrada de ADR 0022, p. ej. http://127.0.0.1:8090 */
  entradaUrl: string;
  entradaSecreto: string;
}

const PREFIJO = '/studio/w/';
const NOMBRE = /^ws-[a-z][a-z0-9-]{2,40}-([0-9a-f]{10})$/;
const MODULO = /^[a-z][a-z0-9-]{2,40}$/;
const QUITADOS = ['cookie', 'authorization', 'x-plataforma-entrada'];

export const urlEditor = (nombre: string) => `${PREFIJO}${nombre}/?folder=/home/coder/proyecto`;

export async function registrarStudio(app: FastifyInstance, o: OpcionesStudio): Promise<void> {
  const entrada = new URL(o.entradaUrl);

  /** Sesión + creador + GitHub asociado. Devuelve el motivo del rechazo o los datos de la persona. */
  async function persona(usuario: UsuarioSesion | null): Promise<{ status: 401 | 403; motivo: string } | { github: string; usuario: UsuarioSesion }> {
    if (!usuario) return { status: 401, motivo: 'No autenticado' };
    const r = await o.roles.obtenerRoles(usuario);
    if (!r.plataforma.includes('creador')) return { status: 403, motivo: 'Hace falta el rol creador' };
    if (!r.github) return { status: 403, motivo: 'Tu usuario no tiene una cuenta de GitHub asociada' };
    return { github: r.github, usuario };
  }

  /** El workspace es de esta persona si el hash de su nombre es el de su `sub`. */
  const esSuyo = (nombre: string, sub: string) => NOMBRE.exec(nombre)?.[1] === hashPersona(sub);

  const conGestor = async <T>(req: FastifyRequest, reply: FastifyReply, f: () => Promise<T>) => {
    try {
      return await f();
    } catch (err) {
      if (err instanceof ErrorWorkspace) return enviarProblema(req, reply, err.status, err.message);
      throw err;
    }
  };

  // --- API del Studio ---------------------------------------------------------------------------
  app.get<{ Params: { modulo: string } }>('/workspaces/:modulo', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const p = await persona(req.usuario);
    if ('status' in p) return enviarProblema(req, reply, p.status, p.motivo);
    if (!MODULO.test(req.params.modulo)) return enviarProblema(req, reply, 400, 'Módulo inválido');
    return conGestor(req, reply, async () => {
      const ws = await o.gestor.estado(p.usuario.sub, req.params.modulo);
      return ws ? { ...ws, url: urlEditor(ws.nombre) } : { modulo: req.params.modulo, existe: false };
    });
  });

  // POST + cookie SameSite=Lax: otro sitio no puede crear ni detener workspaces a nombre de alguien.
  app.post<{ Params: { modulo: string } }>('/workspaces/:modulo/abrir', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const p = await persona(req.usuario);
    if ('status' in p) return enviarProblema(req, reply, p.status, p.motivo);
    if (!MODULO.test(req.params.modulo)) return enviarProblema(req, reply, 400, 'Módulo inválido');
    return conGestor(req, reply, async () => {
      const ws = await o.gestor.asegurar({ sub: p.usuario.sub, github: p.github, modulo: req.params.modulo });
      req.log.info({ sub: p.usuario.sub, workspace: ws.nombre }, 'workspace abierto');
      return { ...ws, url: urlEditor(ws.nombre) };
    });
  });

  app.post<{ Params: { modulo: string } }>('/workspaces/:modulo/detener', async (req, reply) => {
    const p = await persona(req.usuario);
    if ('status' in p) return enviarProblema(req, reply, p.status, p.motivo);
    if (!MODULO.test(req.params.modulo)) return enviarProblema(req, reply, 400, 'Módulo inválido');
    return conGestor(req, reply, async () => {
      await o.gestor.detener(p.usuario.sub, req.params.modulo);
      return reply.code(204).send();
    });
  });

  // --- Editor por HTTP --------------------------------------------------------------------------
  await app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', (_req, payload, done) => done(null, payload));
    await scope.register(replyFrom, { disableRequestLogging: true, retryMethods: [] });

    const manejar = async (req: FastifyRequest<{ Params: { nombre: string } }>, reply: FastifyReply) => {
      const { nombre } = req.params;
      const p = await persona(req.usuario);
      if ('status' in p) {
        const html = req.method === 'GET' && (req.headers.accept ?? '').includes('text/html');
        if (p.status === 401 && html) return reply.redirect(`/auth/login?returnTo=${encodeURIComponent(req.url)}`, 302);
        return enviarProblema(req, reply, p.status, p.motivo);
      }
      if (!esSuyo(nombre, p.usuario.sub)) return enviarProblema(req, reply, 404, 'Workspace inexistente');
      const resto = req.url.slice(`${PREFIJO}${nombre}`.length);
      // code-server usa rutas relativas: sin la barra final se rompen.
      if (resto === '' || resto.startsWith('?')) return reply.redirect(`${PREFIJO}${nombre}/${resto}`, 302);
      return reply.from(new URL(`/w/${nombre}${resto}`, entrada).toString(), {
        timeout: 60_000,
        rewriteRequestHeaders: (_r, headers) => ({
          ...Object.fromEntries(Object.entries(headers).filter(([k]) => !QUITADOS.includes(k))),
          'x-plataforma-entrada': o.entradaSecreto,
        }),
        // El editor no fija cookies en el dominio de la plataforma.
        rewriteHeaders: (headers) => {
          const h = { ...headers };
          delete h['set-cookie'];
          return h;
        },
        onError: (rep, { error }) => {
          req.log.warn({ err: error.message, workspace: nombre }, 'workspace no disponible');
          void enviarProblema(req, rep as FastifyReply, 502, 'El workspace no está disponible (¿está detenido?)');
        },
      });
    };
    scope.all('/studio/w/:nombre', manejar);
    scope.all('/studio/w/:nombre/*', manejar);
  });

  // --- Editor por WebSocket ---------------------------------------------------------------------
  // Las conexiones vivas se cierran antes de apagar: si no, el apagado ordenado (E9) las esperaría.
  const vivas = new Set<Duplex>();
  const seguir = (s: Duplex) => {
    vivas.add(s);
    s.once('close', () => vivas.delete(s));
  };
  app.addHook('preClose', async () => {
    for (const s of vivas) s.destroy();
  });
  app.server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    void manejarUpgrade(req, socket, head).catch(() => cerrar(socket, 500));
  });

  async function manejarUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const url = req.url ?? '';
    const nombre = url.startsWith(PREFIJO) ? url.slice(PREFIJO.length).split(/[/?]/)[0] ?? '' : '';
    if (!NOMBRE.test(nombre)) return cerrar(socket, 404);

    const usuario = await usuarioDeCookie(req.headers.cookie);
    const p = await persona(usuario);
    if ('status' in p) return cerrar(socket, p.status);
    if (!esSuyo(nombre, p.usuario.sub)) return cerrar(socket, 404);

    const resto = url.slice(`${PREFIJO}${nombre}`.length) || '/';
    const destino = connect(Number(entrada.port || 80), entrada.hostname);
    seguir(socket);
    seguir(destino);
    destino.on('error', () => cerrar(socket, 502));
    destino.on('close', () => socket.destroy());
    socket.on('error', () => destino.destroy());
    socket.on('close', () => destino.destroy());
    destino.on('connect', () => {
      const lineas = [`${req.method ?? 'GET'} /w/${nombre}${resto} HTTP/1.1`];
      for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i] ?? '';
        if (!QUITADOS.includes(k.toLowerCase())) lineas.push(`${k}: ${req.rawHeaders[i + 1] ?? ''}`);
      }
      lineas.push(`X-Plataforma-Entrada: ${o.entradaSecreto}`);
      destino.write(`${lineas.join('\r\n')}\r\n\r\n`);
      if (head.length > 0) destino.write(head);
      socket.pipe(destino).pipe(socket);
    });
  }

  async function usuarioDeCookie(cabecera: string | undefined): Promise<UsuarioSesion | null> {
    if (!cabecera) return null;
    const valor = app.parseCookie(cabecera)[COOKIE_SESION];
    if (!valor) return null;
    const r = app.unsignCookie(valor);
    return r.valid && r.value ? o.sesiones.obtener(r.value) : null;
  }
}

function cerrar(socket: Duplex, status: number): void {
  if (!socket.destroyed) socket.end(`HTTP/1.1 ${status} ${status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : status === 404 ? 'Not Found' : 'Bad Gateway'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** Sin gestor configurado (clave de la App o secreto de la entrada), el Studio responde 503. */
export function registrarStudioDeshabilitado(app: FastifyInstance): void {
  const noDisponible = async (req: FastifyRequest, reply: FastifyReply) =>
    enviarProblema(req, reply, 503, 'Studio no configurado (faltan la clave de la App del workspace o el secreto de la entrada)');
  app.get('/workspaces/:modulo', noDisponible);
  app.post('/workspaces/:modulo/abrir', noDisponible);
  app.post('/workspaces/:modulo/detener', noDisponible);
  app.all('/studio/w/*', noDisponible);
}
