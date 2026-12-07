// ADR 0030: registry leído de `main` en GitHub, no del clon local. El clon de la PC puede estar en
// otra rama o sin actualizar; `main` es lo que aprobó Sistemas. Se sincroniza cada pocos minutos
// (árbol + blobs que cambiaron) y, si GitHub no responde, se sigue con lo último leído o con el local.
import { esquemaModulo, type ModuloRegistry } from '@plataforma/contracts';
import type { ClienteGitHub } from '@plataforma/github';
import { parse } from 'yaml';

const ARCHIVO = /^registry\/([a-z][a-z0-9-]{2,40})\.yaml$/;

export interface OpcionesRegistryRemoto {
  gh: ClienteGitHub;
  org: string;
  repo?: string;
  rama?: string;
  /** Respaldo mientras no hubo una sincronización exitosa. */
  local: () => ModuloRegistry[];
  log: { info(o: object, m: string): void; warn(o: object, m: string): void };
}

export interface RegistryRemoto {
  /** Registry vigente: el último leído de GitHub, o el local si todavía no se pudo leer. */
  actual(): ModuloRegistry[];
  /** Lee `registry/*.yaml` de la rama. Un archivo inválido se ignora (se registra) sin frenar al resto. */
  sincronizar(): Promise<void>;
  /** Sincroniza cada `ms` milisegundos (no mantiene vivo el proceso). */
  iniciar(ms: number): void;
}

export function crearRegistryRemoto(o: OpcionesRegistryRemoto): RegistryRemoto {
  const repo = o.repo ?? 'plataforma';
  const rama = o.rama ?? 'main';
  const base = `/repos/${o.org}/${repo}/git`;
  const porSha = new Map<string, ModuloRegistry | null>();
  let modulos: ModuloRegistry[] | null = null;

  async function sincronizar(): Promise<void> {
    const arbol = await o.gh.pedir<{ tree: { path: string; type: string; sha: string }[] }>('GET', `${base}/trees/${rama}?recursive=1`);
    const nuevos: ModuloRegistry[] = [];
    const vigentes = new Set<string>();
    for (const item of arbol.tree) {
      const id = item.type === 'blob' ? ARCHIVO.exec(item.path)?.[1] : undefined;
      if (!id) continue;
      vigentes.add(item.sha);
      if (!porSha.has(item.sha)) {
        const blob = await o.gh.pedir<{ content: string }>('GET', `${base}/blobs/${item.sha}`);
        porSha.set(item.sha, validar(id, Buffer.from(blob.content, 'base64').toString('utf8'), item.path));
      }
      const m = porSha.get(item.sha);
      if (m) nuevos.push(m);
    }
    for (const sha of [...porSha.keys()]) if (!vigentes.has(sha)) porSha.delete(sha);
    const antes = modulos?.map((m) => m.id).join(',');
    modulos = nuevos.sort((a, b) => a.id.localeCompare(b.id));
    if (antes !== modulos.map((m) => m.id).join(',')) o.log.info({ modulos: modulos.map((m) => m.id) }, 'registry sincronizado desde GitHub');
  }

  function validar(id: string, texto: string, ruta: string): ModuloRegistry | null {
    try {
      const r = esquemaModulo.safeParse(parse(texto));
      if (r.success && r.data.id === id) return r.data;
      o.log.warn({ ruta }, 'archivo del registry inválido en GitHub: se ignora');
    } catch {
      o.log.warn({ ruta }, 'archivo del registry con YAML mal formado en GitHub: se ignora');
    }
    return null;
  }

  return {
    actual: () => modulos ?? o.local(),
    sincronizar,
    iniciar(ms) {
      setInterval(() => {
        sincronizar().catch((err: unknown) =>
          o.log.warn({ err: err instanceof Error ? err.message : 'error' }, 'no se pudo sincronizar el registry; se usa el último leído'),
        );
      }, ms).unref();
    },
  };
}
