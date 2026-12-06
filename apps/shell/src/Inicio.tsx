import { Badge, Box, Button, Group, SimpleGrid, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import type { Modulo, Usuario } from './api.js';
import { ETIQUETA_RIESGO, ordenInicio, PRESENTACION_ESTADO, primerNombre, resumenEstados } from './inicio-logica.js';

interface Props {
  usuario: Usuario;
  modulos: Modulo[];
  creador: boolean;
  onAbrir: (m: Modulo) => void;
  onStudio: () => void;
}

/** Inicio "Soft Glass Bento" (ADR 0026): tarjetas de los módulos del usuario y acceso al Studio. */
export function Inicio({ usuario, modulos, creador, onAbrir, onStudio }: Props) {
  const ordenados = ordenInicio(modulos);
  const resumen = resumenEstados(modulos);

  return (
    <Stack p={{ base: 'md', sm: 'xl' }} gap="lg" maw={1200}>
      <div>
        <Title order={1} fz={34} lts="-0.02em">
          Hola, {primerNombre(usuario.nombre, usuario.email)}
        </Title>
        <Text c="pizarra.6" mt={6}>
          {modulos.length > 0
            ? 'Tus módulos y el estado de cada uno, en un solo lugar.'
            : 'Todavía no tenés módulos asignados. Pedile acceso a tu Product Owner o a Sistemas.'}
        </Text>
      </div>

      <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="md">
        {ordenados.map((m, i) => (
          <TarjetaModulo key={m.id} modulo={m} grande={i === 0} onAbrir={onAbrir} />
        ))}

        {creador && (
          <Box className="tarjeta tarjeta-studio ancho-2" p={28} c="pizarra.0" style={{ boxShadow: 'var(--mantine-shadow-lg)' }}>
            <Stack gap="md">
              <Text size="sm" fw={600} c="pizarra.4" lts="0.06em">
                STUDIO
              </Text>
              <Title order={2} fz={24} c="pizarra.0" maw={460} lh={1.25}>
                Desarrollá y mejorá tus módulos con IA, dentro de las reglas de Sistemas.
              </Title>
              <Text size="sm" c="pizarra.3" maw={480} lh={1.5}>
                Editor en el navegador con Claude Code, controles automáticos en cada cambio y revisión de otra persona antes de publicar.
              </Text>
              <Group>
                <Button color="pizarra.0" c="pizarra.9" onClick={onStudio}>
                  Abrir Studio
                </Button>
              </Group>
            </Stack>
          </Box>
        )}

        {modulos.length > 0 && (
          <Box className="tarjeta vidrio ancho-2" p="lg">
            <Title order={3} fz={16} mb="md">
              Tus módulos por etapa
            </Title>
            <SimpleGrid cols={3} spacing="sm">
              <Cifra valor={resumen.produccion} etiqueta="en producción" />
              <Cifra valor={resumen.staging} etiqueta="en staging" />
              <Cifra valor={resumen.desarrollo} etiqueta="en desarrollo" />
            </SimpleGrid>
          </Box>
        )}
      </SimpleGrid>
    </Stack>
  );
}

function TarjetaModulo({ modulo: m, grande, onAbrir }: { modulo: Modulo; grande: boolean; onAbrir: (m: Modulo) => void }) {
  const e = PRESENTACION_ESTADO[m.estado];
  return (
    <UnstyledButton
      className={`tarjeta vidrio tarjeta-enlace${grande ? ' ancho-2' : ''}`}
      p="lg"
      mih={grande ? 200 : 160}
      onClick={() => onAbrir(m)}
      aria-label={`Abrir ${m.nombre} (${e.etiqueta})`}
    >
      <Stack justify="space-between" h="100%" gap="md">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Box w={44} h={44} className="superficie" bd="1px solid pizarra.2" style={{ borderRadius: 14, display: 'grid', placeItems: 'center' }} c="pizarra.7">
            <Text fw={800} ff="heading" size="lg" aria-hidden="true">
              {m.nombre.slice(0, 1).toUpperCase()}
            </Text>
          </Box>
          <Badge radius="xl" size="lg" tt="none" fw={600} bg={e.fondo} c={e.texto}>
            {e.etiqueta}
          </Badge>
        </Group>
        <div>
          <Text ff="heading" fw={700} fz={grande ? 22 : 18}>
            {m.nombre}
          </Text>
          <Text size="sm" c="pizarra.6" mt={4}>
            {m.area} · {ETIQUETA_RIESGO[m.riesgo]}
          </Text>
        </div>
      </Stack>
    </UnstyledButton>
  );
}

function Cifra({ valor, etiqueta }: { valor: number; etiqueta: string }) {
  return (
    <Box className="superficie" bd="1px solid pizarra.2" p="sm" style={{ borderRadius: 16 }}>
      <Text ff="heading" fw={800} fz={28} lh={1.1}>
        {valor}
      </Text>
      <Text size="sm" c="pizarra.6">
        {etiqueta}
      </Text>
    </Box>
  );
}
