// Vigilancia de los módulos desplegados (ADR 0027): consulta /ready cada cierto tiempo y, si un módulo
// falla N veces seguidas, abre un issue de alerta en GitHub (GitHub avisa por mail a quien mira el repo).
// Cuando vuelve a responder, comenta y cierra el issue. También deja el estado en un archivo local.
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { ClienteGitHub } from '@plataforma/github';
import type { EntradaMapa, Entorno } from './tipos.js';

export interface ResultadoSonda {
  ok: boolean;
  /** Motivo corto y sin datos sensibles: "HTTP 503", "sin respuesta en 5 s". */
  detalle: string;
}

export type Sonda = (url: string) => Promise<ResultadoSonda>;

export function crearSonda(o: { fetchFn?: typeof fetch; timeoutMs?: number } = {}): Sonda {
  const f = o.fetchFn ?? fetch;
  const timeoutMs = o.timeoutMs ?? 5000;
  return async (url) => {
    try {
      const res = await f(`${url.replace(/\/$/, '')}/ready`, { signal: AbortSignal.timeout(timeoutMs) });
      return res.ok ? { ok: true, detalle: `HTTP ${res.status}` } : { ok: false, detalle: `HTTP ${res.status}` };
    } catch (err) {
      const nombre = (err as Error).name;
      return { ok: false, detalle: nombre === 'TimeoutError' ? `sin respuesta en ${timeoutMs / 1000} s` : 'no se pudo conectar' };
    }
  };
}

export interface Avisador {
  /** Abre (o reutiliza, si ya hay uno abierto) el issue de alerta del módulo. Devuelve su número. */
  abrir(modulo: string, entorno: Entorno, detalle: string, desde: string): Promise<number>;
  /** Comenta que volvió a responder y cierra el issue. */
  cerrar(numero: number, modulo: string, entorno: Entorno): Promise<void>;
}

export const tituloAlerta = (modulo: string, entorno: Entorno) => `[alerta] ${modulo} no responde en ${entorno}`;

/** Avisador por issues de GitHub. El token necesita Issues (write) sobre el repo de avisos. */
export function crearAvisadorGitHub(o: { gh: ClienteGitHub; org: string; repo: string; ahora?: () => Date }): Avisador {
  const ahora = o.ahora ?? (() => new Date());
  const base = `/repos/${o.org}/${o.repo}/issues`;
  return {
    async abrir(modulo, entorno, detalle, desde) {
      const titulo = tituloAlerta(modulo, entorno);
      const abiertos = await o.gh.pedir<{ number: number; title: string; pull_request?: unknown }[]>('GET', `${base}?state=open&per_page=100`);
      const existente = abiertos.find((i) => !i.pull_request && i.title === titulo);
      if (existente) return existente.number;
      const cuerpo = [
        `El módulo **${modulo}** no responde \`/ready\` en **${entorno}** desde ${desde}.`,
        '',
        `- Último resultado: ${detalle}`,
        '- Causas habituales: la base de Supabase está pausada, Docker está detenido o el contenedor se cayó.',
        '- Diagnóstico local: `docker ps` y `docker logs` del contenedor del módulo en la PC de la plataforma.',
        '',
        'La plataforma cierra este issue sola cuando el módulo vuelve a responder.',
      ].join('\n');
      const creado = await o.gh.pedir<{ number: number }>('POST', base, { title: titulo, body: cuerpo });
      return creado.number;
    },
    async cerrar(numero, modulo, entorno) {
      await o.gh.pedir('POST', `${base}/${numero}/comments`, {
        body: `${modulo} volvió a responder en ${entorno} (${ahora().toISOString()}).`,
      });
      await o.gh.pedir('PATCH', `${base}/${numero}`, { state: 'closed', state_reason: 'completed' });
    },
  };
}

export interface EstadoModulo {
  ok: boolean;
  detalle: string;
  /** Desde cuándo está en este estado (ISO). */
  desde: string;
  fallasSeguidas: number;
  issue?: number;
}

export interface EstadoSalud {
  entorno: Entorno;
  revisado: string;
  modulos: Record<string, EstadoModulo>;
}

export interface OpcionesVigilante {
  entorno: Entorno;
  sonda: Sonda;
  avisador?: Avisador | undefined;
  /** Fallas seguidas antes de alertar (evita alertas por un reinicio de segundos). */
  umbral?: number;
  ahora?: () => Date;
  guardar?: ((estado: EstadoSalud) => Promise<void>) | undefined;
  log: (m: string) => void;
}

export function crearVigilante(o: OpcionesVigilante) {
  const umbral = o.umbral ?? 2;
  const ahora = o.ahora ?? (() => new Date());
  const estados = new Map<string, EstadoModulo>();
  let avisador = o.avisador;

  const avisar = async (accion: (a: Avisador) => Promise<void>, modulo: string) => {
    if (!avisador) return;
    try {
      await accion(avisador);
    } catch (err) {
      // Sin permiso de Issues u otra falla de GitHub: se avisa en el log y se sigue vigilando.
      o.log(`${modulo}: no se pudo actualizar la alerta en GitHub (${(err as Error).message})`);
      if (/→ (401|403|404):/.test((err as Error).message)) {
        o.log('alertas por GitHub desactivadas hasta reiniciar: la App necesita el permiso Issues (write)');
        avisador = undefined;
      }
    }
  };

  return {
    estados: () => Object.fromEntries(estados),
    async revisar(mapa: Record<string, EntradaMapa>): Promise<EstadoSalud> {
      const momento = ahora().toISOString();
      for (const id of [...estados.keys()]) if (!(id in mapa)) estados.delete(id);

      for (const [id, entrada] of Object.entries(mapa)) {
        const r = await o.sonda(entrada.url);
        const previo = estados.get(id);
        const actual: EstadoModulo = previo
          ? { ...previo }
          : { ok: true, detalle: r.detalle, desde: momento, fallasSeguidas: 0 };

        if (r.ok) {
          if (!actual.ok) {
            o.log(`${id}: volvió a responder`);
            actual.desde = momento;
            const numero = actual.issue;
            if (numero !== undefined) await avisar((a) => a.cerrar(numero, id, o.entorno), id);
            delete actual.issue;
          }
          actual.ok = true;
          actual.fallasSeguidas = 0;
        } else {
          actual.fallasSeguidas++;
          if (actual.fallasSeguidas === 1) o.log(`${id}: /ready falló (${r.detalle})`);
          if (actual.ok && actual.fallasSeguidas >= umbral) {
            actual.ok = false;
            actual.desde = momento;
            o.log(`${id}: NO RESPONDE (${r.detalle}); alerta`);
            await avisar(async (a) => {
              actual.issue = await a.abrir(id, o.entorno, r.detalle, momento);
            }, id);
          }
        }
        actual.detalle = r.detalle;
        estados.set(id, actual);
      }

      const salud: EstadoSalud = { entorno: o.entorno, revisado: momento, modulos: Object.fromEntries(estados) };
      if (o.guardar) await o.guardar(salud);
      return salud;
    },
  };
}

/** Guarda el estado en un JSON con escritura atómica (temporal + rename). */
export function guardarEstadoEn(ruta: string) {
  return async (estado: EstadoSalud) => {
    await mkdir(dirname(ruta), { recursive: true });
    const tmp = `${ruta}.tmp`;
    await writeFile(tmp, `${JSON.stringify(estado, null, 2)}\n`);
    await rename(tmp, ruta);
  };
}
