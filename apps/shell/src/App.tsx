import { AppShell, Avatar, Burger, Button, Center, Group, Loader, NavLink, ScrollArea, Stack, Text, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useCallback, useEffect, useState } from 'react';
import { crearApi, NoAutenticadoError, URL_LOGIN, type Modulo, type Usuario } from './api.js';
import { agruparPorSeccion, iniciales, moduloSeleccionado } from './menu.js';
import { Inicio } from './Inicio.js';
import { PRESENTACION_ESTADO } from './inicio-logica.js';
import { Studio } from './Studio.js';
import { esCreador } from './studio-logica.js';

const enStudio = () => new URLSearchParams(window.location.search).get('vista') === 'studio';

const api = crearApi();

type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'listo'; usuario: Usuario; modulos: Modulo[] };

export function App() {
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const [actual, setActual] = useState<Modulo | null>(null);
  const [studio, setStudio] = useState(enStudio);
  const [abierto, { toggle, close }] = useDisclosure();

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
    };
    window.addEventListener('popstate', alVolver);
    return () => window.removeEventListener('popstate', alVolver);
  }, [estado]);

  const abrir = useCallback(
    (m: Modulo | null) => {
      setActual(m);
      setStudio(false);
      window.history.pushState(null, '', m ? `/?m=${encodeURIComponent(m.id)}` : '/');
      close();
    },
    [close],
  );

  const abrirStudio = useCallback(() => {
    setActual(null);
    setStudio(true);
    window.history.pushState(null, '', '/?vista=studio');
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
          </Group>
          <Group gap={10} wrap="nowrap" bg="white" bd="1px solid pizarra.2" p={4} pr={6} style={{ borderRadius: 14 }}>
            <Avatar radius="md" size={32} color="pizarra.7" variant="filled">
              {iniciales(usuario.nombre, usuario.email)}
            </Avatar>
            <Text size="sm" fw={600} visibleFrom="sm">
              {usuario.nombre ?? usuario.email}
            </Text>
            <Button variant="subtle" color="pizarra.7" size="xs" onClick={() => void salir()}>
              Cerrar sesión
            </Button>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="sm">
        <ScrollArea>
          <Stack gap={2} mb="sm">
            <NavLink label="Inicio" active={!actual && !studio} onClick={() => abrir(null)} fw={500} style={{ borderRadius: 12 }} />
            {esCreador(usuario) && (
              <NavLink label="Studio" description="Trabajá en tus módulos con IA" active={studio} onClick={abrirStudio} fw={500} style={{ borderRadius: 12 }} />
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
        {studio && esCreador(usuario) ? (
          <ScrollArea h="calc(100vh - 64px)">
            <Studio api={api} />
          </ScrollArea>
        ) : actual ? (
          <iframe
            key={actual.id}
            title={actual.nombre}
            src={actual.url}
            style={{ border: 0, width: '100%', height: 'calc(100vh - 64px)', display: 'block', background: '#FFFFFF' }}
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
