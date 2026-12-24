import {
  ActionIcon,
  AppShell,
  Avatar,
  Burger,
  Button,
  Center,
  Group,
  Loader,
  NavLink,
  ScrollArea,
  Select,
  Stack,
  Text,
  UnstyledButton,
  useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useCallback, useEffect, useState } from 'react';
import { crearApi, NoAutenticadoError, URL_LOGIN, type Modulo, type Usuario } from './api.js';
import { agruparPorSeccion, iniciales, moduloSeleccionado, urlConTema } from './menu.js';
import { Inicio } from './Inicio.js';
import { PRESENTACION_ESTADO } from './inicio-logica.js';
import { Permisos } from './Permisos.js';
import { veTodosLosPermisos } from './permisos-logica.js';
import { Studio } from './Studio.js';
import { esCreador } from './studio-logica.js';

const enStudio = () => new URLSearchParams(window.location.search).get('vista') === 'studio';
const enPermisos = () => new URLSearchParams(window.location.search).get('vista') === 'permisos';

const api = crearApi();

type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'listo'; usuario: Usuario; modulos: Modulo[] };

export function App() {
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const [actual, setActual] = useState<Modulo | null>(null);
  const [studio, setStudio] = useState(enStudio);
  const [permisos, setPermisos] = useState(enPermisos);
  const [abierto, { toggle, close }] = useDisclosure();
  // Los módulos (plantilla 0.8.0) siguen el modo que eligió la persona: se lo pasa ?tema= al abrirlos.
  const esquema = useComputedColorScheme('light', { getInitialValueInEffect: false });

  useEffect(() => {
    Promise.all([api.usuario(), api.modulos()])
      .then(([usuario, modulos]) => {
        setEstado({ tipo: 'listo', usuario, modulos });
        setActual(moduloSeleccionado(window.location.search, modulos));
      })
      .catch((err: unknown) => {
        if (err instanceof NoAutenticadoError) window.location.assign(URL_LOGIN);
        else setEstado({ tipo: 'error', mensaje: err instanceof Error ? err.message : 'Error inesperado' });
      });
  }, []);

  // Navegación con el historial del navegador (atrás/adelante).
  useEffect(() => {
    const alVolver = () => {
      if (estado.tipo === 'listo') setActual(moduloSeleccionado(window.location.search, estado.modulos));
      setStudio(enStudio());
      setPermisos(enPermisos());
    };
    window.addEventListener('popstate', alVolver);
    return () => window.removeEventListener('popstate', alVolver);
  }, [estado]);

  const abrir = useCallback(
    (m: Modulo | null) => {
      setActual(m);
      setStudio(false);
      setPermisos(false);
      window.history.pushState(null, '', m ? `/?m=${encodeURIComponent(m.id)}` : '/');
      close();
    },
    [close],
  );

  const abrirStudio = useCallback(() => {
    setActual(null);
    setStudio(true);
    setPermisos(false);
    window.history.pushState(null, '', '/?vista=studio');
    close();
  }, [close]);

  const abrirPermisos = useCallback(() => {
    setActual(null);
    setStudio(false);
    setPermisos(true);
    window.history.pushState(null, '', '/?vista=permisos');
    close();
  }, [close]);

  const salir = async () => {
    await api.cerrarSesion();
    window.location.assign('/');
  };

  if (estado.tipo === 'cargando') {
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    );
  }
  if (estado.tipo === 'error') {
    return (
      <Center h="100vh">
        <Stack align="center">
          <Text c="red">{estado.mensaje}</Text>
          <Button onClick={() => window.location.reload()}>Reintentar</Button>
        </Stack>
      </Center>
    );
  }

  const { usuario, modulos } = estado;
  return (
    <AppShell
      header={{ height: 64 }}
      navbar={{ width: 260, breakpoint: 'sm', collapsed: { mobile: !abierto } }}
      padding={0}
      classNames={{ header: 'vidrio', navbar: 'vidrio' }}
      styles={{ header: { borderTop: 0, borderLeft: 0, borderRight: 0 }, navbar: { borderTop: 0, borderLeft: 0, borderBottom: 0 } }}
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger opened={abierto} onClick={toggle} hiddenFrom="sm" size="sm" aria-label="Menú" />
            <UnstyledButton onClick={() => abrir(null)} aria-label="Ir al inicio">
              <Group gap={10} wrap="nowrap">
                <Logo />
                <Text ff="heading" fw={800} fz={17}>
                  Plataforma
                </Text>
              </Group>
            </UnstyledButton>
            {actual && (
              <Text c="pizarra.6" visibleFrom="xs">
                / {actual.nombre}
              </Text>
            )}
            {studio && (
              <Text c="pizarra.6" visibleFrom="xs">
                / Studio
              </Text>
            )}
            {permisos && (
              <Text c="pizarra.6" visibleFrom="xs">
                / Permisos
              </Text>
            )}
          </Group>
          <Group gap="sm" wrap="nowrap">
          <BuscadorModulos modulos={modulos} onElegir={abrir} />
          <BotonModo />
          <Group gap={10} wrap="nowrap" className="superficie" bd="1px solid pizarra.2" p={4} pr={6} style={{ borderRadius: 14 }}>
            <Avatar radius="md" size={32} color="pizarra.7" variant="filled">
              {iniciales(usuario.nombre, usuario.email)}
            </Avatar>
            <Text size="sm" fw={600} visibleFrom="sm">
              {usuario.nombre ?? usuario.email}
            </Text>
            <Button variant="subtle" color="gray" size="xs" onClick={() => void salir()}>
              Cerrar sesión
            </Button>
          </Group>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="sm">
        <ScrollArea>
          <Stack gap={2} mb="sm">
            <NavLink label="Inicio" active={!actual && !studio && !permisos} onClick={() => abrir(null)} fw={500} style={{ borderRadius: 12 }} />
            {esCreador(usuario) && (
              <NavLink label="Studio" description="Trabajá en tus módulos con IA" active={studio} onClick={abrirStudio} fw={500} style={{ borderRadius: 12 }} />
            )}
            {veTodosLosPermisos(usuario) && (
              <NavLink label="Permisos" description="Quién tiene qué rol" active={permisos} onClick={abrirPermisos} fw={500} style={{ borderRadius: 12 }} />
            )}
          </Stack>
          {agruparPorSeccion(modulos).map((s) => (
            <Stack key={s.nombre} gap={2} mb="sm">
              <Text size="xs" fw={600} c="pizarra.6" tt="uppercase" lts="0.08em" px="sm" pt="sm" pb={4}>
                {s.nombre}
              </Text>
              {s.modulos.map((m) => (
                <NavLink
                  key={m.id}
                  label={m.nombre}
                  active={actual?.id === m.id}
                  onClick={() => abrir(m)}
                  fw={500}
                  style={{ borderRadius: 12 }}
                  rightSection={
                    <span
                      className="punto"
                      role="img"
                      aria-label={PRESENTACION_ESTADO[m.estado].etiqueta}
                      title={PRESENTACION_ESTADO[m.estado].etiqueta}
                      style={{ background: PRESENTACION_ESTADO[m.estado].punto }}
                    />
                  }
                />
              ))}
            </Stack>
          ))}
          {modulos.length === 0 && (
            <Text size="sm" c="pizarra.6" p="sm">
              Todavía no tenés módulos asignados.
            </Text>
          )}
        </ScrollArea>
      </AppShell.Navbar>

      <AppShell.Main style={{ height: '100vh' }}>
        {permisos ? (
          <ScrollArea h="calc(100vh - 64px)">
            <Permisos api={api} />
          </ScrollArea>
        ) : studio && esCreador(usuario) ? (
          <ScrollArea h="calc(100vh - 64px)">
            <Studio api={api} />
          </ScrollArea>
        ) : actual ? (
          <iframe
            key={`${actual.id}-${esquema}`}
            title={actual.nombre}
            src={urlConTema(actual.url, esquema)}
            style={{ border: 0, width: '100%', height: 'calc(100vh - 64px)', display: 'block', background: 'transparent' }}
          />
        ) : (
          <ScrollArea h="calc(100vh - 64px)">
            <Inicio usuario={usuario} modulos={modulos} creador={esCreador(usuario)} onAbrir={abrir} onStudio={abrirStudio} />
          </ScrollArea>
        )}
      </AppShell.Main>
    </AppShell>
  );
}

/** Buscador de módulos del menú (ADR 0026): escribir, elegir y abrir. */
function BuscadorModulos({ modulos, onElegir }: { modulos: Modulo[]; onElegir: (m: Modulo) => void }) {
  const [valor, setValor] = useState<string | null>(null);
  if (modulos.length === 0) return null;
  return (
    <Select
      visibleFrom="sm"
      w={260}
      radius="md"
      searchable
      clearable
      placeholder="Buscar módulos…"
      aria-label="Buscar módulos"
      nothingFoundMessage="Ningún módulo coincide"
      data={agruparPorSeccion(modulos).map((s) => ({ group: s.nombre, items: s.modulos.map((m) => ({ value: m.id, label: m.nombre })) }))}
      value={valor}
      onChange={(id) => {
        const m = modulos.find((x) => x.id === id);
        if (m) onElegir(m);
        setValor(null);
      }}
      leftSection={
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.6" y2="16.6" />
        </svg>
      }
      classNames={{ input: 'superficie' }}
    />
  );
}

/** Alterna modo claro / oscuro; Mantine guarda la elección en el navegador. */
function BotonModo() {
  const { setColorScheme } = useMantineColorScheme();
  const actual = useComputedColorScheme('light', { getInitialValueInEffect: true });
  const oscuro = actual === 'dark';
  return (
    <ActionIcon
      variant="default"
      size={40}
      radius="md"
      onClick={() => setColorScheme(oscuro ? 'light' : 'dark')}
      aria-label={oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
      title={oscuro ? 'Modo claro' : 'Modo oscuro'}
    >
      {oscuro ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
    </ActionIcon>
  );
}

function Logo() {
  return (
    <Center w={34} h={34} bg="pizarra.9" style={{ borderRadius: 10 }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F4F6F9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="2" />
        <rect x="14" y="3" width="7" height="7" rx="2" />
        <rect x="3" y="14" width="7" height="7" rx="2" />
        <rect x="14" y="14" width="7" height="7" rx="2" />
      </svg>
    </Center>
  );
}
