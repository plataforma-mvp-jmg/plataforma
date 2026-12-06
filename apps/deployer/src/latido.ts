// Latido del deployer (ADR 0029): en cada vuelta de vigilancia deja la hora en una variable de Actions
// del repo de avisos (DEPLOYER_LATIDO_<ENTORNO>). Un workflow programado en GitHub la revisa y abre un
// issue si el deployer dejó de reportar: así se detecta que se cayó aunque la PC no pueda avisar.
import { ErrorGitHub, type ClienteGitHub } from '@plataforma/github';
import type { Entorno } from './tipos.js';

export const nombreVariable = (entorno: Entorno) => `DEPLOYER_LATIDO_${entorno.toUpperCase()}`;

export function crearLatido(o: { gh: ClienteGitHub; org: string; repo: string; entorno: Entorno; ahora?: () => Date; log: (m: string) => void }) {
  const ahora = o.ahora ?? (() => new Date());
  const nombre = nombreVariable(o.entorno);
  const base = `/repos/${o.org}/${o.repo}/actions/variables`;
  let activo = true;

  return async (): Promise<void> => {
    if (!activo) return;
    const value = ahora().toISOString();
    try {
      try {
        await o.gh.pedir('PATCH', `${base}/${nombre}`, { name: nombre, value });
      } catch (err) {
        if (!(err instanceof ErrorGitHub && err.status === 404)) throw err;
        await o.gh.pedir('POST', base, { name: nombre, value });
      }
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : 'error';
      o.log(`latido: no se pudo actualizar ${nombre} (${mensaje})`);
      // Sin el permiso Variables (write) no tiene sentido reintentar en cada vuelta.
      // (un 422 al pedir el token también: la App no tiene ese permiso concedido).
      if ((err instanceof ErrorGitHub && [401, 403].includes(err.status)) || /\b(401|403|422)\b/.test(mensaje)) {
        o.log('latido desactivado hasta reiniciar: la App necesita el permiso Variables (write)');
        activo = false;
      }
    }
  };
}
