import { Alert, Badge, Group, Loader, SimpleGrid, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import { ErrorApi, NoAutenticadoError, URL_LOGIN, type crearApi, type PermisosModulo, type VistaPermisos } from './api.js';
import { filtrarPermisos, resumenPermisos, textoPar } from './permisos-logica.js';

type Api = ReturnType<typeof crearApi>;

const COLOR_RIESGO = { bajo: 'green', medio: 'yellow', alto: 'red' } as const;

/**
 * Vista de permisos (ADR 0032), solo lectura: quién tiene qué rol en cada módulo y qué asignaciones
 * rompen la segregación de funciones. Se asigna en la fuente de roles, no acá.
 */
export function Permisos({ api }: { api: Api }) {
  const [vista, setVista] = useState<VistaPermisos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [texto, setTexto] = useState('');

  useEffect(() => {
    api
      .permisos()
      .then(setVista)
      .catch((err: unknown) => {
        if (err instanceof NoAutenticadoError) window.location.assign(URL_LOGIN);
        else setError(err instanceof ErrorApi || err instanceof Error ? err.message : 'Error inesperado');
      });
  }, [api]);

  const visibles = useMemo(() => (vista ? filtrarPermisos(vista.modulos, texto) : []), [vista, texto]);

  if (error) {
    return (
      <Stack p="xl" maw={1100}>
        <Title order={2}>Permisos</Title>
        <Alert color="red" title="No se pudo cargar">
          {error}
        </Alert>
      </Stack>
    );
  }
  if (!vista) return <Loader m="xl" />;

  const total = resumenPermisos(vista);
  return (
    <Stack p="xl" gap="lg" maw={1100}>
      <div>
        <Title order={2}>Permisos</Title>
        <Text c="pizarra.6" mt={4}>
          {vista.alcance === 'todos' ? 'Todos los módulos' : 'Los módulos donde sos Product Owner'}. Vista de solo lectura: los
          roles se asignan en la fuente de roles de la plataforma.
        </Text>
      </div>

      <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="md">
        <Cifra valor={total.modulos} etiqueta="Módulos" />
        <Cifra valor={total.asignaciones} etiqueta="Asignaciones" />
        <Cifra valor={total.conflictos} etiqueta="Conflictos" alerta={total.conflictos > 0} />
        <Cifra valor={total.huerfanas} etiqueta="Huérfanas" alerta={total.huerfanas > 0} />
      </SimpleGrid>

      {total.conflictos > 0 && (
        <Alert color="red" title="Hay personas con roles incompatibles">
          Mientras la asignación no se corrija, la plataforma les quita todos los roles en ese módulo.
        </Alert>
      )}

      <TextInput
        placeholder="Filtrar por módulo, persona o rol"
        aria-label="Filtrar permisos"
        value={texto}
        onChange={(e) => setTexto(e.currentTarget.value)}
        radius="md"
        classNames={{ input: 'superficie' }}
        maw={420}
      />

      {visibles.map((m) => (
        <TarjetaModulo key={m.id} m={m} />
      ))}
      {visibles.length === 0 && <Text c="pizarra.6">Ningún módulo coincide con el filtro.</Text>}

      {vista.huerfanas.length > 0 && (
        <div className="tarjeta superficie" style={{ padding: 24 }}>
          <Title order={4}>Asignaciones huérfanas</Title>
          <Text size="sm" c="pizarra.6" mb="sm">
            Roles sobre módulos que no existen o están retirados. Conviene quitarlos de la fuente de roles.
          </Text>
          <TablaSimple filas={vista.huerfanas.map((h) => [h.email, h.modulo, h.roles.join(', ')])} columnas={['Persona', 'Módulo', 'Roles']} />
        </div>
      )}
    </Stack>
  );
}

function Cifra({ valor, etiqueta, alerta = false }: { valor: number; etiqueta: string; alerta?: boolean }) {
  return (
    <div className="tarjeta superficie" style={{ padding: 20 }}>
      <Text ff="heading" fw={800} fz={28} {...(alerta ? { c: 'red.8' } : {})}>
        {valor}
      </Text>
      <Text size="sm" c="pizarra.6">
        {etiqueta}
      </Text>
    </div>
  );
}

function TarjetaModulo({ m }: { m: PermisosModulo }) {
  return (
    <section className="tarjeta superficie" style={{ padding: 24 }} aria-labelledby={`permisos-${m.id}`}>
      <Group justify="space-between" align="flex-start" mb="sm">
        <div>
          <Title order={4} id={`permisos-${m.id}`}>
            {m.nombre}
          </Title>
          <Text size="sm" c="pizarra.6">
            {m.area} · PO: {m.productOwner}
          </Text>
        </div>
        <Group gap={6}>
          <Badge color={COLOR_RIESGO[m.riesgo]} variant="light">
            Riesgo {m.riesgo}
          </Badge>
          {m.sox && (
            <Badge color="grape" variant="light">
              SOX
            </Badge>
          )}
        </Group>
      </Group>
      {m.rolesIncompatibles.length > 0 && (
        <Text size="sm" mb="sm">
          <Text span fw={600}>
            Roles incompatibles:
          </Text>{' '}
          {m.rolesIncompatibles.map(textoPar).join(' · ')}
        </Text>
      )}
      {m.asignaciones.length === 0 ? (
        <Text size="sm" c="pizarra.6">
          Nadie tiene roles en este módulo.
        </Text>
      ) : (
        <Table.ScrollContainer minWidth={520}>
          <Table verticalSpacing="sm" highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Persona</Table.Th>
                <Table.Th>Roles</Table.Th>
                <Table.Th>Estado</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {m.asignaciones.map((a) => (
                <Table.Tr key={a.email}>
                  <Table.Td>{a.email}</Table.Td>
                  <Table.Td>{a.roles.join(', ')}</Table.Td>
                  <Table.Td>
                    {a.conflictos.length > 0 ? (
                      <Badge color="red" variant="light">
                        Sin acceso: {a.conflictos.map(textoPar).join(' · ')}
                      </Badge>
                    ) : (
                      <Badge color="green" variant="light">
                        Vigente
                      </Badge>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
    </section>
  );
}

function TablaSimple({ columnas, filas }: { columnas: string[]; filas: string[][] }) {
  return (
    <Table.ScrollContainer minWidth={420}>
      <Table verticalSpacing="xs">
        <Table.Thead>
          <Table.Tr>
            {columnas.map((c) => (
              <Table.Th key={c}>{c}</Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {filas.map((f) => (
            <Table.Tr key={f.join('|')}>
              {f.map((celda, i) => (
                <Table.Td key={columnas[i] ?? i}>{celda}</Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
