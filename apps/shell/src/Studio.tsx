import { Alert, Anchor, Badge, Button, Group, Loader, Modal, SegmentedControl, Stack, Table, Text, Textarea, TextInput, Title } from '@mantine/core';
import { useCallback, useEffect, useState } from 'react';
import { AltaModulo } from './AltaModulo.js';
import { ErrorApi, NoAutenticadoError, URL_LOGIN, type crearApi, type ModuloStudio } from './api.js';
import { ETIQUETA_ESTADO, estadoWorkspace, validarPr } from './studio-logica.js';

type Api = ReturnType<typeof crearApi>;

const mensaje = (err: unknown) => (err instanceof ErrorApi || err instanceof Error ? err.message : 'Error inesperado');

/** Studio (ADR 0024): tus módulos, su workspace y los botones para trabajar con la IA y pedir revisión. */
export function Studio({ api }: { api: Api }) {
  const [datos, setDatos] = useState<{ rama: string; modulos: ModuloStudio[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [pr, setPr] = useState<ModuloStudio | null>(null);
  const [alta, setAlta] = useState(false);

  const manejarError = useCallback((err: unknown) => {
    if (err instanceof NoAutenticadoError) window.location.assign(URL_LOGIN);
    else setError(mensaje(err));
  }, []);

  const cargar = useCallback(() => {
    api.workspaces().then(setDatos).catch(manejarError);
  }, [api, manejarError]);
  useEffect(cargar, [cargar]);

  const abrirEditor = async (m: ModuloStudio) => {
    // La pestaña se abre ya (en el clic): si se abre después del await, el navegador la bloquea.
    const pestaña = window.open('about:blank', '_blank');
    setOcupado(m.id);
    setError(null);
    try {
      const { url } = await api.abrirWorkspace(m.id);
      if (pestaña) pestaña.location.href = url;
      else window.location.assign(url);
      cargar();
    } catch (err) {
      pestaña?.close();
      manejarError(err);
    } finally {
      setOcupado(null);
    }
  };

  const detener = async (m: ModuloStudio) => {
    setOcupado(m.id);
    setError(null);
    try {
      await api.detenerWorkspace(m.id);
      cargar();
    } catch (err) {
      manejarError(err);
    } finally {
      setOcupado(null);
    }
  };

  if (!datos && !error) return <Loader m="xl" />;

  return (
    <Stack p={{ base: 'md', sm: 'xl' }} gap="lg" maw={1200}>
      <Group justify="space-between" align="flex-end" gap="md">
        <div style={{ flex: '1 1 420px' }}>
          <Title order={1} fz={34} lts="-0.02em">
            Studio
          </Title>
          <Text c="pizarra.6" mt={6}>
            Trabajá en tus módulos con la IA. Cada módulo tiene su espacio de trabajo; los cambios van a la rama{' '}
            <Text span ff="monospace">{datos?.rama ?? 'ws/…'}</Text> y Sistemas los revisa antes de publicarlos.
          </Text>
        </div>
        <Button size="md" onClick={() => setAlta(true)}>
          Nuevo módulo
        </Button>
      </Group>
      {alta && <AltaModulo api={api} onCerrar={() => setAlta(false)} />}

      {error && (
        <Alert color="red" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {datos && datos.modulos.length === 0 && (
        <Text c="pizarra.6">
          Todavía no tenés módulos para trabajar. Pedí uno nuevo con <b>Nuevo módulo</b>, o pedile a Sistemas un rol en el módulo que querés mejorar.
        </Text>
      )}

      {datos && datos.modulos.length > 0 && (
        <Table.ScrollContainer minWidth={720} className="tarjeta vidrio" p="xs">
        <Table verticalSpacing="md" horizontalSpacing="md" highlightOnHover highlightOnHoverColor="rgba(255, 255, 255, 0.75)" borderColor="pizarra.2">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Módulo</Table.Th>
              <Table.Th>Riesgo</Table.Th>
              <Table.Th>Espacio de trabajo</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {datos.modulos.map((m) => {
              const estado = estadoWorkspace(m);
              const etiqueta = ETIQUETA_ESTADO[estado];
              return (
                <Table.Tr key={m.id}>
                  <Table.Td>
                    <Text fw={500}>{m.nombre}</Text>
                    <Text size="xs" c="dimmed" ff="monospace">{m.repo}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Badge variant="light" tt="none" radius="xl" color={m.riesgo === 'alto' ? 'red' : m.riesgo === 'medio' ? 'orange' : 'pizarra'}>
                      {m.riesgo}
                    </Badge>
                  </Table.Td>
                  <Table.Td>
                    <Badge variant="dot" color={etiqueta.color}>{etiqueta.texto}</Badge>
                  </Table.Td>
                  <Table.Td>
                    <Group gap="xs" justify="flex-end">
                      {estado === 'funcionando' && (
                        <Button size="sm" variant="default" disabled={ocupado === m.id} onClick={() => void detener(m)}>
                          Detener
                        </Button>
                      )}
                      {estado !== 'sin-workspace' && (
                        <Button size="sm" variant="default" fw={600} onClick={() => setPr(m)}>
                          Abrir PR
                        </Button>
                      )}
                      <Button size="sm" loading={ocupado === m.id} onClick={() => void abrirEditor(m)}>
                        Abrir editor
                      </Button>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
        </Table.ScrollContainer>
      )}

      {pr && datos && <FormularioPr api={api} modulo={pr} rama={datos.rama} onCerrar={() => setPr(null)} />}
    </Stack>
  );
}

function FormularioPr({ api, modulo, rama, onCerrar }: { api: Api; modulo: ModuloStudio; rama: string; onCerrar: () => void }) {
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [alcanceIa, setAlcanceIa] = useState<'todo' | 'parcial'>('todo');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = async () => {
    const invalido = validarPr(titulo, descripcion);
    if (invalido) return setError(invalido);
    setEnviando(true);
    setError(null);
    try {
      const { url } = await api.pedirPr({ modulo: modulo.id, rama, titulo: titulo.trim(), descripcion, alcanceIa });
      // GitHub pide autorizar la primera vez; después vuelve a la plataforma, que abre el PR y redirige a él.
      window.location.assign(url);
    } catch (err) {
      if (err instanceof NoAutenticadoError) window.location.assign(URL_LOGIN);
      else setError(mensaje(err));
      setEnviando(false);
    }
  };

  return (
    <Modal opened onClose={onCerrar} title={`Pedir revisión — ${modulo.nombre}`} size="lg">
      <Stack>
        <Text size="sm" c="dimmed">
          Se abre un Pull Request a tu nombre con los cambios de la rama <Text span ff="monospace">{rama}</Text>. Antes de esto, el
          agente tiene que haber hecho <Text span ff="monospace">git push</Text>. Sistemas lo revisa y lo aprueba; nadie aprueba su propio cambio.
        </Text>
        <TextInput label="Título" placeholder="Ej.: Filtro por fecha en el listado" value={titulo} onChange={(e) => setTitulo(e.currentTarget.value)} maxLength={120} required />
        <Textarea label="Qué cambia y por qué" placeholder="Contá el pedido o el problema que resuelve." value={descripcion} onChange={(e) => setDescripcion(e.currentTarget.value)} maxLength={1500} autosize minRows={3} />
        <div>
          <Text size="sm" fw={500} mb={4}>¿Cuánto del cambio hizo la IA?</Text>
          <SegmentedControl value={alcanceIa} onChange={(v) => setAlcanceIa(v as 'todo' | 'parcial')} data={[{ label: 'Todo', value: 'todo' }, { label: 'Una parte', value: 'parcial' }]} />
          <Text size="xs" c="dimmed" mt={4}>Se declara en el PR (control GOB-06).</Text>
        </div>
        {error && <Alert color="red">{error}</Alert>}
        <Text size="xs" c="dimmed">
          GitHub te va a pedir autorizar la aplicación de la plataforma la primera vez.{' '}
          <Anchor size="xs" href="https://docs.github.com/es/apps/using-github-apps/authorizing-github-apps" target="_blank" rel="noreferrer">
            Qué significa
          </Anchor>
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onCerrar}>Cancelar</Button>
          <Button loading={enviando} onClick={() => void enviar()}>Abrir PR</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
