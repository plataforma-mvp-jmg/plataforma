import { ErrorGitHub, type ClienteGitHub, type Metodo } from '@plataforma/github';
import { describe, expect, it } from 'vitest';
import { crearLatido, nombreVariable } from '../src/latido.js';

function ghFalso(respuestas: ((m: Metodo, r: string) => unknown)[]) {
  const pedidos: { metodo: Metodo; ruta: string; cuerpo?: unknown }[] = [];
  let i = 0;
  const gh: ClienteGitHub = {
    async pedir<T>(metodo: Metodo, ruta: string, cuerpo?: unknown) {
      pedidos.push({ metodo, ruta, cuerpo });
      const r = respuestas[i++];
      const valor = r ? r(metodo, ruta) : {};
      if (valor instanceof Error) throw valor;
      return valor as T;
    },
    async buscar() {
      return null;
    },
  };
  return { gh, pedidos };
}

const AHORA = () => new Date('2026-12-06T12:00:00Z');

describe('latido del deployer', () => {
  it('nombre de la variable por entorno', () => {
    expect(nombreVariable('staging')).toBe('DEPLOYER_LATIDO_STAGING');
    expect(nombreVariable('production')).toBe('DEPLOYER_LATIDO_PRODUCTION');
  });

  it('actualiza la variable con la hora', async () => {
    const { gh, pedidos } = ghFalso([() => ({})]);
    await crearLatido({ gh, org: 'o', repo: 'plataforma', entorno: 'staging', ahora: AHORA, log: () => undefined })();
    expect(pedidos).toEqual([
      { metodo: 'PATCH', ruta: '/repos/o/plataforma/actions/variables/DEPLOYER_LATIDO_STAGING', cuerpo: { name: 'DEPLOYER_LATIDO_STAGING', value: '2026-12-06T12:00:00.000Z' } },
    ]);
  });

  it('la crea si todavía no existe', async () => {
    const { gh, pedidos } = ghFalso([(m, r) => new ErrorGitHub(404, m, r, 'Not Found'), () => ({})]);
    await crearLatido({ gh, org: 'o', repo: 'plataforma', entorno: 'production', ahora: AHORA, log: () => undefined })();
    expect(pedidos[1]).toMatchObject({ metodo: 'POST', ruta: '/repos/o/plataforma/actions/variables', cuerpo: { name: 'DEPLOYER_LATIDO_PRODUCTION' } });
  });

  it('sin permiso se desactiva; otros errores solo se registran', async () => {
    const logs: string[] = [];
    const sinPermiso = ghFalso([(m, r) => new ErrorGitHub(403, m, r, 'Resource not accessible by integration')]);
    const latir = crearLatido({ gh: sinPermiso.gh, org: 'o', repo: 'p', entorno: 'staging', log: (m) => logs.push(m) });
    await latir();
    await latir();
    expect(sinPermiso.pedidos).toHaveLength(1);
    expect(logs.some((l) => l.includes('desactivado'))).toBe(true);

    const caido = ghFalso([(m, r) => new ErrorGitHub(502, m, r, 'Server Error'), () => ({})]);
    const latir2 = crearLatido({ gh: caido.gh, org: 'o', repo: 'p', entorno: 'staging', log: () => undefined });
    await latir2();
    await latir2();
    expect(caido.pedidos).toHaveLength(2);
  });
});
