import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ErrorGitHub, type ClienteGitHub, type Metodo } from '@plataforma/github';
import { describe, expect, it } from 'vitest';
import type { EntradaMapa } from '../src/tipos.js';
import { crearAvisadorGitHub, crearSonda, crearVigilante, guardarEstadoEn, tituloAlerta, type Avisador, type ResultadoSonda } from '../src/vigilancia.js';

const entrada = (url: string): EntradaMapa => ({ url, digest: 'sha256:x', pedido: 1, desplegado: '2026-12-06T00:00:00Z' });
const mapa = { notas: entrada('http://127.0.0.1:4100') };

function avisadorFalso() {
  const hechos: string[] = [];
  const a: Avisador = {
    async abrir(modulo, entorno, detalle) {
      hechos.push(`abrir ${modulo} ${entorno} ${detalle}`);
      return 7;
    },
    async cerrar(numero, modulo) {
      hechos.push(`cerrar ${numero} ${modulo}`);
    },
  };
  return { a, hechos };
}

function sondaSecuencia(resultados: boolean[]) {
  let i = 0;
  return async (): Promise<ResultadoSonda> => {
    const ok = resultados[i++] ?? true;
    return ok ? { ok, detalle: 'HTTP 200' } : { ok, detalle: 'HTTP 503' };
  };
}

describe('vigilante', () => {
  it('alerta recién a la segunda falla seguida y cierra cuando vuelve', async () => {
    const { a, hechos } = avisadorFalso();
    const logs: string[] = [];
    const v = crearVigilante({ entorno: 'staging', sonda: sondaSecuencia([true, false, false, false, true]), avisador: a, log: (m) => logs.push(m) });

    await v.revisar(mapa);
    await v.revisar(mapa);
    expect(hechos).toEqual([]);
    const caido = await v.revisar(mapa);
    expect(hechos).toEqual(['abrir notas staging HTTP 503']);
    expect(caido.modulos.notas).toMatchObject({ ok: false, issue: 7, fallasSeguidas: 2 });

    await v.revisar(mapa); // sigue caído: no repite la alerta
    expect(hechos).toHaveLength(1);

    const vuelto = await v.revisar(mapa);
    expect(hechos).toEqual(['abrir notas staging HTTP 503', 'cerrar 7 notas']);
    expect(vuelto.modulos.notas).toMatchObject({ ok: true, fallasSeguidas: 0 });
    expect(vuelto.modulos.notas?.issue).toBeUndefined();
    expect(logs.some((l) => l.includes('NO RESPONDE'))).toBe(true);
  });

  it('una falla aislada no alerta', async () => {
    const { a, hechos } = avisadorFalso();
    const v = crearVigilante({ entorno: 'production', sonda: sondaSecuencia([false, true, false, true]), avisador: a, log: () => undefined });
    for (let i = 0; i < 4; i++) await v.revisar(mapa);
    expect(hechos).toEqual([]);
  });

  it('olvida los módulos que ya no están en el mapa', async () => {
    const v = crearVigilante({ entorno: 'staging', sonda: sondaSecuencia([true, true]), log: () => undefined });
    await v.revisar(mapa);
    const r = await v.revisar({});
    expect(r.modulos).toEqual({});
  });

  it('sin permiso de Issues desactiva las alertas pero sigue vigilando', async () => {
    let intentos = 0;
    const a: Avisador = {
      async abrir() {
        intentos++;
        throw new ErrorGitHub(403, 'POST', '/repos/o/plataforma/issues', 'Resource not accessible by integration');
      },
      async cerrar() {
        intentos++;
      },
    };
    const logs: string[] = [];
    const v = crearVigilante({ entorno: 'staging', sonda: sondaSecuencia([false, false, true, false, false]), avisador: a, log: (m) => logs.push(m) });
    for (let i = 0; i < 5; i++) await v.revisar(mapa);
    expect(intentos).toBe(1);
    expect(logs.some((l) => l.includes('desactivadas'))).toBe(true);
  });

  it('guarda el estado en un archivo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'salud-'));
    try {
      const ruta = join(dir, 'sub', 'salud.staging.json');
      const v = crearVigilante({ entorno: 'staging', sonda: sondaSecuencia([true]), guardar: guardarEstadoEn(ruta), log: () => undefined, ahora: () => new Date('2026-12-06T12:00:00Z') });
      await v.revisar(mapa);
      const guardado = JSON.parse(readFileSync(ruta, 'utf8')) as { revisado: string; modulos: Record<string, { ok: boolean }> };
      expect(guardado.revisado).toBe('2026-12-06T12:00:00.000Z');
      expect(guardado.modulos.notas?.ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('sonda', () => {
  it('ok con 200, falla con 503, con timeout y sin conexión', async () => {
    const urls: string[] = [];
    const respuesta = (status: number) => (async (u: string) => (urls.push(u), new Response('', { status }))) as unknown as typeof fetch;
    expect(await crearSonda({ fetchFn: respuesta(200) })('http://127.0.0.1:4100/')).toEqual({ ok: true, detalle: 'HTTP 200' });
    expect(urls[0]).toBe('http://127.0.0.1:4100/ready');
    expect(await crearSonda({ fetchFn: respuesta(503) })('http://x')).toEqual({ ok: false, detalle: 'HTTP 503' });

    const timeout = (async () => {
      throw Object.assign(new Error('t'), { name: 'TimeoutError' });
    }) as unknown as typeof fetch;
    expect(await crearSonda({ fetchFn: timeout, timeoutMs: 5000 })('http://x')).toEqual({ ok: false, detalle: 'sin respuesta en 5 s' });

    const rechazo = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    expect(await crearSonda({ fetchFn: rechazo })('http://x')).toEqual({ ok: false, detalle: 'no se pudo conectar' });
  });
});

describe('avisador de GitHub', () => {
  function ghFalso(abiertos: { number: number; title: string; pull_request?: unknown }[]) {
    const pedidos: { metodo: Metodo; ruta: string; cuerpo?: unknown }[] = [];
    const gh: ClienteGitHub = {
      async pedir<T>(metodo: Metodo, ruta: string, cuerpo?: unknown) {
        pedidos.push({ metodo, ruta, cuerpo });
        if (metodo === 'GET') return abiertos as T;
        if (metodo === 'POST' && ruta.endsWith('/issues')) return { number: 42 } as T;
        return {} as T;
      },
      async buscar() {
        return null;
      },
    };
    return { gh, pedidos };
  }

  it('abre un issue nuevo con título estable', async () => {
    const { gh, pedidos } = ghFalso([{ number: 3, title: 'otra cosa' }]);
    const n = await crearAvisadorGitHub({ gh, org: 'o', repo: 'plataforma' }).abrir('notas', 'staging', 'HTTP 503', '2026-12-06T12:00:00Z');
    expect(n).toBe(42);
    expect(pedidos[1]).toMatchObject({ metodo: 'POST', ruta: '/repos/o/plataforma/issues', cuerpo: { title: '[alerta] notas no responde en staging' } });
  });

  it('reutiliza el issue abierto (por ejemplo, después de reiniciar el deployer)', async () => {
    const { gh, pedidos } = ghFalso([{ number: 9, title: tituloAlerta('notas', 'staging') }, { number: 10, title: tituloAlerta('notas', 'staging'), pull_request: {} }]);
    expect(await crearAvisadorGitHub({ gh, org: 'o', repo: 'plataforma' }).abrir('notas', 'staging', 'x', 'y')).toBe(9);
    expect(pedidos).toHaveLength(1);
  });

  it('comenta y cierra', async () => {
    const { gh, pedidos } = ghFalso([]);
    await crearAvisadorGitHub({ gh, org: 'o', repo: 'plataforma', ahora: () => new Date('2026-12-06T13:00:00Z') }).cerrar(42, 'notas', 'staging');
    expect(pedidos.map((p) => `${p.metodo} ${p.ruta}`)).toEqual(['POST /repos/o/plataforma/issues/42/comments', 'PATCH /repos/o/plataforma/issues/42']);
    expect(pedidos[1]?.cuerpo).toEqual({ state: 'closed', state_reason: 'completed' });
  });
});
