// Verificación compacta (mismo criterio que el ADR 0003 de la plantilla de módulos): corre los mismos pasos que
// `pnpm verify`, pero muestra una línea por paso que pasa y, del paso que falla, solo las últimas líneas.
// Así cada vuelta de la IA lee decenas de líneas en vez de cientos (menos tokens, mismo control).
// La CI sigue usando `pnpm verify` completo.
import { spawnSync } from 'node:child_process';

const PASOS = [
  ['lint', 'lint'],
  ['build', 'build'],
  ['tipos', 'typecheck'],
  ['tests', 'test'],
];
const LINEAS_ERROR = Number(process.env.VERIFICAR_LINEAS ?? 40);
const COLORES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const sinColores = (t) => t.replace(COLORES, '');

for (const [nombre, script] of PASOS) {
  const inicio = Date.now();
  // En Windows pnpm es un .cmd y necesita shell: se pasa como un solo texto (los nombres son fijos, no del usuario).
  const enWindows = process.platform === 'win32';
  const r = spawnSync(enWindows ? `pnpm run --silent ${script}` : 'pnpm', enWindows ? [] : ['run', '--silent', script], {
    encoding: 'utf8',
    shell: enWindows,
    env: { ...process.env, FORCE_COLOR: '0', CI: process.env.CI ?? '1' },
    maxBuffer: 64 * 1024 * 1024,
  });
  const segundos = ((Date.now() - inicio) / 1000).toFixed(1);
  if (r.status === 0) {
    process.stdout.write(`✓ ${nombre} (${segundos} s)\n`);
    continue;
  }
  const salida = sinColores(`${r.stdout ?? ''}${r.stderr ?? ''}`)
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  process.stdout.write(`✗ ${nombre} falló (${segundos} s). Últimas ${Math.min(LINEAS_ERROR, salida.length)} líneas:\n`);
  process.stdout.write(`${salida.slice(-LINEAS_ERROR).join('\n')}\n`);
  process.stdout.write(`\nCorregí ese paso y volvé a correr \`pnpm check\`. Salida completa: \`pnpm ${script}\`.\n`);
  process.exit(1);
}
process.stdout.write('Todo en verde.\n');
