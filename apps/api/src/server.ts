import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PERMISOS_TOKEN_WORKSPACE } from '@plataforma/contracts';
import { crearClienteGitHub, crearEmisorTokensRepo } from '@plataforma/github';
import { dockerCli, GestorWorkspaces } from '@plataforma/workspaces';
import type { FastifyBaseLogger } from 'fastify';
// Punto de entrada: carga configuración, arranca y apaga ordenadamente (E9).
import { construirApp } from './app.js';
import { crearEmisorJwt } from './auth/emisor.js';
import { crearProveedorOidc } from './auth/oidc.js';
import { ProveedorRolesConRegistry, ProveedorRolesYaml } from './auth/roles.js';
import { AlmacenSesionesMemoria } from './auth/sesiones.js';
import { authHabilitada, cargarConfig } from './config.js';
import { ModulosDesplegados } from './gateway/despliegues.js';
import { parsearModulos } from './gateway/modulos.js';
import { cargarRegistry } from './registry/registry.js';
import { crearRegistryRemoto } from './registry/remoto.js';

const config = cargarConfig();
const auth =
  authHabilitada(config) && config.OIDC_CLIENT_ID && config.OIDC_CLIENT_SECRET
    ? {
        proveedor: crearProveedorOidc({
          issuer: config.OIDC_ISSUER,
          clientId: config.OIDC_CLIENT_ID,
          clientSecret: config.OIDC_CLIENT_SECRET,
          redirectUri: new URL('/auth/callback', config.PLATFORM_URL_PUBLICA).toString(),
          dominioSugerido: config.OIDC_DOMINIO_REQUERIDO,
        }),
        sesiones: new AlmacenSesionesMemoria({ ttlMs: config.SESSION_TTL_MIN * 60_000 }),
      }
    : undefined;
const emisor = await crearEmisorJwt({
  issuer: config.PLATFORM_ISSUER,
  jwkPrivada: config.PLATFORM_JWT_PRIVATE_JWK,
  jwkPublicaAnterior: config.PLATFORM_JWT_PUBLIC_JWK_ANTERIOR,
});
const fijos = parsearModulos(config.GATEWAY_MODULOS);
const modulos = config.GATEWAY_MAPA_PATH ? new ModulosDesplegados(fijos, resolve(config.GATEWAY_MAPA_PATH)) : fijos;
const registry = cargarRegistry(resolve(config.REGISTRY_DIR));
const shell = { registry, dir: resolve(config.SHELL_DIR) };

// ADR 0030: el registry vivo se lee de `main` en GitHub (lo aprobado por Sistemas), con el local de
// respaldo. Token de la App del workspace acotado a `plataforma`, solo lectura.
// Los avisos se guardan hasta que existe el logger de la app.
let logApp: FastifyBaseLogger | null = null;
const logDiferido = {
  info: (o: object, m: string) => logApp?.info(o, m),
  warn: (o: object, m: string) => logApp?.warn(o, m),
};
const registryLocal = () => cargarRegistry(resolve(config.REGISTRY_DIR));
const remoto =
  config.WORKSPACE_APP_KEY_PATH && config.WORKSPACE_APP_CLIENT_ID
    ? (() => {
        const emitir = crearEmisorTokensRepo({
          clientId: config.WORKSPACE_APP_CLIENT_ID,
          clavePrivada: readFileSync(config.WORKSPACE_APP_KEY_PATH, 'utf8'),
          org: config.GITHUB_ORG,
          permisos: { contents: 'read' },
        });
        return crearRegistryRemoto({
          gh: crearClienteGitHub({ token: async () => (await emitir('plataforma')).token }),
          org: config.GITHUB_ORG,
          local: registryLocal,
          log: logDiferido,
        });
      })()
    : undefined;

// I5-3b (ADR 0023/0024): gestor de workspaces, si están la clave de la App y el secreto de la entrada.
// El registry se relee en cada uso: un módulo retirado deja de ser editable sin reiniciar.
const registryVivo = () => (remoto ? remoto.actual() : registryLocal());

// ADR 0030: quien es responsable técnico de un módulo en el registry lo trabaja en el Studio sin tocar roles.
const roles = (log: FastifyBaseLogger) => new ProveedorRolesConRegistry(new ProveedorRolesYaml(resolve(config.ROLES_YAML_PATH), log), registryVivo, log);
const gestor =
  config.WORKSPACE_APP_KEY_PATH && config.WORKSPACE_APP_CLIENT_ID && config.WORKSPACE_ENTRADA_SECRETO
    ? new GestorWorkspaces({
        docker: dockerCli(),
        registry: registryVivo,
        emitirToken: crearEmisorTokensRepo({
          clientId: config.WORKSPACE_APP_CLIENT_ID,
          clavePrivada: readFileSync(config.WORKSPACE_APP_KEY_PATH, 'utf8'),
          org: config.GITHUB_ORG,
          permisos: { ...PERMISOS_TOKEN_WORKSPACE },
        }),
        org: config.GITHUB_ORG,
        imagen: config.WORKSPACE_IMAGEN,
      })
    : undefined;
const studio =
  gestor && config.WORKSPACE_ENTRADA_SECRETO
    ? { gestor, registry: registryVivo, entradaUrl: config.WORKSPACE_ENTRADA_URL, entradaSecreto: config.WORKSPACE_ENTRADA_SECRETO }
    : undefined;

// ADR 0028: alta de módulos. Token de la App del workspace acotado al repo `plataforma`, con contents y
// pull_requests (rama alta/<id> y su PR). Se emite uno nuevo en cada llamada a GitHub.
const altas =
  config.WORKSPACE_APP_KEY_PATH && config.WORKSPACE_APP_CLIENT_ID
    ? (() => {
        const emitir = crearEmisorTokensRepo({
          clientId: config.WORKSPACE_APP_CLIENT_ID,
          clavePrivada: readFileSync(config.WORKSPACE_APP_KEY_PATH, 'utf8'),
          org: config.GITHUB_ORG,
          permisos: { contents: 'write', pull_requests: 'write' },
        });
        return { registry: registryVivo, gh: crearClienteGitHub({ token: async () => (await emitir('plataforma')).token }) };
      })()
    : undefined;

// ADR 0034: el PR de un workspace lo abre la App, con un token acotado al repo del módulo: puede leer el
// código y abrir PRs, pero no escribir en ramas (la rama la empujó el agente con su propio token, ADR 0020).
const prs =
  config.WORKSPACE_APP_KEY_PATH && config.WORKSPACE_APP_CLIENT_ID
    ? (() => {
        const emitir = crearEmisorTokensRepo({
          clientId: config.WORKSPACE_APP_CLIENT_ID,
          clavePrivada: readFileSync(config.WORKSPACE_APP_KEY_PATH, 'utf8'),
          org: config.GITHUB_ORG,
          permisos: { contents: 'read', pull_requests: 'write' },
        });
        return { gh: (repo: string) => crearClienteGitHub({ token: async () => (await emitir(repo)).token }) };
      })()
    : undefined;

const app = construirApp({
  config,
  emisor,
  roles,
  modulos,
  shell,
  permisos: { registry: registryVivo },
  ...(auth ? { auth } : {}),
  ...(studio ? { studio } : {}),
  ...(altas ? { altas } : {}),
  ...(prs ? { prs } : {}),
});
logApp = app.log;
if (remoto) {
  try {
    await remoto.sincronizar();
  } catch (err) {
    app.log.warn({ err: err instanceof Error ? err.message : 'error' }, 'registry de GitHub no disponible al arrancar: se usa el local');
  }
  remoto.iniciar(2 * 60_000);
}

// Los tokens de los workspaces duran 1 hora: se renuevan cada 45 minutos (ADR 0023).
if (gestor) {
  setInterval(() => {
    gestor
      .renovarTokens()
      .then((r) => app.log.info({ renovados: r.renovados.length, fallidos: r.fallidos }, 'tokens de workspaces renovados'))
      .catch((err: unknown) => app.log.error({ err: err instanceof Error ? err.message : 'error' }, 'no se pudieron renovar los tokens'));
  }, 45 * 60_000).unref();
  app.log.info({ imagen: config.WORKSPACE_IMAGEN }, 'Studio: gestor de workspaces activo');
} else {
  app.log.warn('Studio deshabilitado: faltan WORKSPACE_APP_KEY_PATH, WORKSPACE_APP_CLIENT_ID o WORKSPACE_ENTRADA_SECRETO');
}
app.log.info({ modulos: registry.map((m) => m.id) }, 'registry cargado');
if (modulos instanceof ModulosDesplegados) {
  modulos.log = app.log;
  app.log.info({ ruta: resolve(config.GATEWAY_MAPA_PATH ?? '') }, 'gateway: módulos del mapa de despliegues (recarga en caliente)');
}
if (modulos.size > 0) app.log.info({ modulos: [...modulos.keys()] }, 'gateway: módulos montados');
if (emisor.efimera) app.log.warn('JWT con clave efímera (solo local): los tokens dejan de valer al reiniciar');
if (!auth) app.log.warn('login deshabilitado: falta OIDC_CLIENT_ID, OIDC_CLIENT_SECRET o SESSION_SECRET');

let cerrando = false;
async function apagar(senal: string): Promise<void> {
  if (cerrando) return;
  cerrando = true;
  app.log.info({ senal }, 'apagado ordenado');
  try {
    await app.close(); // deja de aceptar requests y espera los que están en curso
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, 'error al cerrar');
    process.exit(1);
  }
}

process.on('SIGTERM', () => void apagar('SIGTERM'));
process.on('SIGINT', () => void apagar('SIGINT'));

try {
  await app.listen({ port: config.PORT, host: config.HOST });
} catch (err) {
  app.log.fatal({ err }, 'no se pudo iniciar');
  process.exit(1);
}
