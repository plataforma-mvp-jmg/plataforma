import { describe, expect, it } from 'vitest';
import { crearApi, ErrorApi, NoAutenticadoError, type ModuloStudio } from '../src/api.js';
import { esCreador, estadoWorkspace, validarPr } from '../src/studio-logica.js';

const base: ModuloStudio = { id: 'notas', nombre: 'Notas', repo: 'modulo-notas', riesgo: 'bajo', workspace: null };

describe('Studio en el Shell', () => {
  it('solo los creadores ven el Studio', () => {
    expect(esCreador({ sub: 'a', email: null, nombre: null, roles: { plataforma: ['creador'] } })).toBe(true);
    expect(esCreador({ sub: 'a', email: null, nombre: null, roles: { plataforma: ['usuario'] } })).toBe(false);
    expect(esCreador({ sub: 'a', email: null, nombre: null })).toBe(false);
  });

  it('estado del workspace', () => {
    expect(estadoWorkspace(base)).toBe('sin-workspace');
    expect(estadoWorkspace({ ...base, workspace: { corriendo: false, url: '/x' } })).toBe('detenido');
    expect(estadoWorkspace({ ...base, workspace: { corriendo: true, url: '/x' } })).toBe('funcionando');
  });

  it('valida el PR con las reglas de la API', () => {
    expect(validarPr('  abc ', '')).toMatch('al menos 5');
    expect(validarPr('x'.repeat(121), '')).toMatch('hasta 120');
    expect(validarPr('Filtro por fecha', 'x'.repeat(1501))).toMatch('1500');
    expect(validarPr('Filtro por fecha', 'ok')).toBeNull();
  });

  it('la API del Studio manda POST con JSON y devuelve el mensaje legible de los errores', async () => {
    const llamadas: { url: string; init?: RequestInit }[] = [];
    const api = crearApi(async (url, init) => {
      llamadas.push({ url, ...(init ? { init } : {}) });
      if (url.endsWith('/abrir')) return Response.json({ title: 'No tenés un rol en ese módulo' }, { status: 403 });
      if (url.endsWith('/detener')) return new Response(null, { status: 204 });
      if (url === '/workspaces') return Response.json({}, { status: 401 });
      return Response.json({ url: 'https://github.com/login/oauth/authorize?x=1' });
    });
    await expect(api.abrirWorkspace('notas')).rejects.toEqual(new ErrorApi('No tenés un rol en ese módulo'));
    await expect(api.detenerWorkspace('notas')).resolves.toBeUndefined();
    await expect(api.workspaces()).rejects.toBeInstanceOf(NoAutenticadoError);
    await expect(api.pedirPr({ modulo: 'notas', rama: 'ws/ana', titulo: 'Título', descripcion: '', alcanceIa: 'todo' })).resolves.toEqual({ url: 'https://github.com/login/oauth/authorize?x=1' });
    const pr = llamadas.at(-1);
    expect(pr?.init?.method).toBe('POST');
    expect(JSON.parse(String(pr?.init?.body))).toMatchObject({ modulo: 'notas', alcanceIa: 'todo' });
  });
});
