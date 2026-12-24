// Gestor de workspaces (ADR 0023): un contenedor por persona y módulo, en la red interna de ADR 0022,
// con el token de GitHub de 1 hora (ADR 0020) escrito en un tmpfs y renovado antes de vencer.
import { createHash } from 'node:crypto';
import { PERMISOS_TOKEN_WORKSPACE, repoParaWorkspace, type ModuloResumen } from '@plataforma/contracts';
import type { TokenRepo } from '@plataforma/github';
import type { Docker } from './docker.js';

export class ErrorWorkspace extends Error {
  constructor(
    message: string,
    readonly status: 404 | 409 | 422 | 502,
  ) {
    super(message);
  }
}

export interface OpcionesGestor {
  docker: Docker;
  /** Registry vigente (se pide cada vez: puede cambiar sin reiniciar). */
  registry: () => readonly ModuloResumen[];
  /** Emisor de tokens por repo (crearEmisorTokensRepo con PERMISOS_TOKEN_WORKSPACE). */
  emitirToken: (repo: string) => Promise<TokenRepo>;
  org: string;
  imagen: string;
  red?: string;
  proxy?: string;
  /** Límites del contenedor. */
  memoria?: string;
  cpus?: string;
}

export interface PedidoWorkspace {
  /** `sub` de la sesión (identidad estable de la persona). */
  sub: string;
  /** ADR 0034: identificador interno de la persona (alias o cuenta de GitHub). Autor de los commits. */
  autor: string;
  modulo: string;
}

export interface EstadoWorkspace {
  nombre: string;
  modulo: string;
  repo: string;
  corriendo: boolean;
}

const ETIQUETA = 'plataforma.workspace';
const AUTOR = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** Hash corto y estable del `sub`: el nombre del contenedor no expone la identidad. */
export const hashPersona = (sub: string) => createHash('sha256').update(sub).digest('hex').slice(0, 10);

/** `ws-<modulo>-<hash>`: el formato que acepta la entrada (ADR 0022). */
export const nombreWorkspace = (sub: string, modulo: string) => `ws-${modulo}-${hashPersona(sub)}`;

export const ramaWorkspace = (autor: string) => `ws/${autor.toLowerCase()}`;

export class GestorWorkspaces {
  private readonly red: string;
  private readonly proxy: string;

  constructor(private readonly o: OpcionesGestor) {
    this.red = o.red ?? 'plat-ws';
    this.proxy = o.proxy ?? 'http://plat-ws-salida:3128';
  }

  /** Crea o arranca el workspace, le deja un token vigente y devuelve su estado. Idempotente. */
  async asegurar(p: PedidoWorkspace): Promise<EstadoWorkspace> {
    if (!AUTOR.test(p.autor)) throw new ErrorWorkspace('identificador de autor inválido', 422);
    const destino = repoParaWorkspace(this.o.registry(), p.modulo);
    if (!destino.ok) throw new ErrorWorkspace(destino.motivo, 422);
    const nombre = nombreWorkspace(p.sub, p.modulo);

    const actual = await this.inspeccionar(nombre);
    let nuevo = false;
    if (!actual) {
      await this.crear(nombre, p, destino.repo);
      nuevo = true;
    } else if (actual.repo !== destino.repo) {
      throw new ErrorWorkspace('el workspace existente apunta a otro repo', 409);
    } else if (!actual.corriendo) {
      await this.docker(['start', nombre], 'no se pudo arrancar el workspace');
    }

    await this.escribirToken(nombre, destino.repo);
    if (nuevo) await this.prepararRepo(nombre, p.autor, destino.repo);
    return { nombre, modulo: p.modulo, repo: destino.repo, corriendo: true };
  }

  async estado(sub: string, modulo: string): Promise<EstadoWorkspace | null> {
    const nombre = nombreWorkspace(sub, modulo);
    const actual = await this.inspeccionar(nombre);
    return actual ? { nombre, modulo, repo: actual.repo, corriendo: actual.corriendo } : null;
  }

  /** Detiene (no borra: el código y la sesión de Claude quedan en sus volúmenes). */
  async detener(sub: string, modulo: string): Promise<void> {
    const nombre = nombreWorkspace(sub, modulo);
    if (!(await this.inspeccionar(nombre))) throw new ErrorWorkspace('no hay workspace para ese módulo', 404);
    await this.docker(['stop', '-t', '10', nombre], 'no se pudo detener el workspace');
  }

  /**
   * Renueva el token de todos los workspaces que están corriendo. Lo llama la API cada 45 minutos
   * (los tokens duran 60). Un fallo en uno no frena a los demás; devuelve los que fallaron.
   */
  async renovarTokens(): Promise<{ renovados: string[]; fallidos: string[] }> {
    const r = await this.o.docker.ejecutar(['ps', '--filter', `label=${ETIQUETA}=1`, '--format', '{{.Names}}\t{{.Label "plataforma.repo"}}']);
    const renovados: string[] = [];
    const fallidos: string[] = [];
    for (const linea of r.salida.split('\n').filter(Boolean)) {
      const [nombre = '', repo = ''] = linea.split('\t');
      try {
        await this.escribirToken(nombre, repo);
        renovados.push(nombre);
      } catch {
        fallidos.push(nombre);
      }
    }
    return { renovados, fallidos };
  }

  private async inspeccionar(nombre: string): Promise<{ corriendo: boolean; repo: string } | null> {
    const r = await this.o.docker.ejecutar(['container', 'inspect', '--format', '{{.State.Running}}\t{{index .Config.Labels "plataforma.repo"}}', nombre]);
    if (r.codigo !== 0) return null;
    const [corriendo = '', repo = ''] = r.salida.split('\t');
    return { corriendo: corriendo === 'true', repo };
  }

  private async crear(nombre: string, p: PedidoWorkspace, repo: string): Promise<void> {
    const persona = hashPersona(p.sub);
    await this.docker(
      [
        'run', '-d', '--name', nombre,
        '--network', this.red,
        '--restart', 'no',
        '--label', `${ETIQUETA}=1`,
        '--label', `plataforma.modulo=${p.modulo}`,
        '--label', `plataforma.repo=${repo}`,
        '--label', `plataforma.persona=${persona}`,
        // Mínimo privilegio: sin capacidades ni escalada, con límites de recursos.
        '--cap-drop', 'ALL',
        '--security-opt', 'no-new-privileges',
        '--memory', this.o.memoria ?? '4g',
        '--cpus', this.o.cpus ?? '2',
        '--pids-limit', '1024',
        // Token en memoria, solo del usuario coder (uid 1000 en la imagen de code-server).
        '--tmpfs', '/run/plataforma:uid=1000,gid=1000,mode=0700',
        '-v', `${nombre}-codigo:/home/coder/proyecto`,
        '-v', `ws-claude-${persona}:/home/coder/.claude`,
        '-e', `HTTPS_PROXY=${this.proxy}`,
        '-e', `HTTP_PROXY=${this.proxy}`,
        '-e', 'NO_PROXY=localhost,127.0.0.1',
        this.o.imagen,
        '--auth', 'none',
        '--bind-addr', '0.0.0.0:8080',
        '/home/coder/proyecto',
      ],
      'no se pudo crear el workspace',
    );
  }

  /** El token va por stdin y se reemplaza de forma atómica (nunca queda a medio escribir). */
  private async escribirToken(nombre: string, repo: string): Promise<void> {
    let token: TokenRepo;
    try {
      token = await this.o.emitirToken(repo);
    } catch {
      throw new ErrorWorkspace('GitHub no emitió el token del workspace', 502);
    }
    await this.docker(
      ['exec', '-i', '-u', 'coder', nombre, 'sh', '-c', 'umask 077 && cat > /run/plataforma/gh-token.tmp && mv /run/plataforma/gh-token.tmp /run/plataforma/gh-token'],
      'no se pudo entregar el token al workspace',
      token.token,
    );
  }

  /** Primera vez: clona el repo, autor de commits = la persona, rama ws/<usuario>. */
  private async prepararRepo(nombre: string, autor: string, repo: string): Promise<void> {
    const git = (args: string[], msg: string) => this.docker(['exec', '-u', 'coder', '-w', '/home/coder/proyecto', nombre, 'git', ...args], msg);
    const vacio = await this.o.docker.ejecutar(['exec', '-u', 'coder', nombre, 'test', '-d', '/home/coder/proyecto/.git']);
    if (vacio.codigo !== 0) await git(['clone', '--quiet', `https://github.com/${this.o.org}/${repo}.git`, '.'], 'no se pudo clonar el repo del módulo');
    // ADR 0034: el autor es el identificador interno; el dominio .invalid (RFC 2606) no es un email real.
    await git(['config', 'user.name', autor], 'no se pudo configurar git');
    await git(['config', 'user.email', `${autor.toLowerCase()}@plataforma.invalid`], 'no se pudo configurar git');
    const rama = ramaWorkspace(autor);
    const existe = await this.o.docker.ejecutar(['exec', '-u', 'coder', '-w', '/home/coder/proyecto', nombre, 'git', 'rev-parse', '--verify', '--quiet', rama]);
    if (existe.codigo !== 0) await git(['switch', '--quiet', '-c', rama], 'no se pudo crear la rama de trabajo');
  }

  private async docker(args: string[], mensaje: string, entrada?: string): Promise<string> {
    const r = await this.o.docker.ejecutar(args, entrada);
    if (r.codigo !== 0) throw new ErrorWorkspace(mensaje, 502);
    return r.salida;
  }
}

export { PERMISOS_TOKEN_WORKSPACE };
