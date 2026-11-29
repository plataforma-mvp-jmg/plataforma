// Acceso a Docker por su CLI (Docker Desktop en la PC). Interfaz mínima para poder probar el gestor
// sin Docker. Los argumentos van separados (spawn sin shell): nada se interpreta por una consola.
import { spawn } from 'node:child_process';

export interface ResultadoDocker {
  codigo: number;
  salida: string;
  error: string;
}

export interface Docker {
  /** Corre `docker <args>`. `entrada` va por stdin (p. ej. un token: nunca en los argumentos). */
  ejecutar(args: readonly string[], entrada?: string): Promise<ResultadoDocker>;
}

export function dockerCli(binario = 'docker', timeoutMs = 120_000): Docker {
  return {
    ejecutar: (args, entrada) =>
      new Promise((resolver, rechazar) => {
        const p = spawn(binario, [...args], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, timeout: timeoutMs });
        let salida = '';
        let error = '';
        p.stdout.on('data', (d: Buffer) => (salida += d.toString()));
        p.stderr.on('data', (d: Buffer) => (error += d.toString()));
        p.on('error', rechazar);
        p.on('close', (codigo) => resolver({ codigo: codigo ?? 1, salida: salida.trim(), error: error.trim() }));
        p.stdin.end(entrada ?? '');
      }),
  };
}
