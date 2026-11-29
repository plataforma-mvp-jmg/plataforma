import { describe, expect, it } from 'vitest';
import { dockerCli } from '../src/index.js';

// Node hace de "docker": se prueba el manejo real de argumentos, stdin, stdout, stderr y código de salida.
const falso = dockerCli(process.execPath);

describe('dockerCli', () => {
  it('pasa los argumentos sin shell y la entrada por stdin', async () => {
    const r = await falso.ejecutar(['-e', 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(process.argv[1]+":"+d))', 'a b;c'], 'secreto');
    expect(r).toEqual({ codigo: 0, salida: 'a b;c:secreto', error: '' });
  });

  it('devuelve el código de salida y el stderr', async () => {
    const r = await falso.ejecutar(['-e', 'console.error("mal");process.exit(3)']);
    expect(r).toMatchObject({ codigo: 3, error: 'mal' });
  });

  it('rechaza si el binario no existe', async () => {
    await expect(dockerCli('binario-que-no-existe-xyz').ejecutar(['ps'])).rejects.toThrow();
  });
});
