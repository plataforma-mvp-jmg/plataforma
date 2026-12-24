import { Alert, Anchor, Button, Checkbox, Group, Modal, MultiSelect, Select, SimpleGrid, Stack, Switch, Text, Textarea, TextInput } from '@mantine/core';
import { useState } from 'react';
import { EMPRESAS, idDesdeNombre, parsearIncompatibles, riesgoMinimo, validarAlta } from './alta-logica.js';
import { ErrorApi, NoAutenticadoError, URL_LOGIN, type crearApi, type PedidoAlta } from './api.js';

type Api = ReturnType<typeof crearApi>;

const INICIAL: PedidoAlta = {
  id: '',
  nombre: '',
  objetivo: '',
  area: '',
  empresas: [],
  productOwner: '',
  riesgo: 'bajo',
  criticidad: 'baja',
  clasificacion: 'interna',
  datosPersonales: false,
  sox: false,
  justificacionSox: '',
  seccion: '',
  rolesIncompatibles: [],
};

/** Formulario de alta (ADR 0028): abre un PR en el registry que Sistemas revisa antes de crear el módulo. */
export function AltaModulo({ api, onCerrar }: { api: Api; onCerrar: () => void }) {
  const [p, setP] = useState<PedidoAlta>(INICIAL);
  const [idTocado, setIdTocado] = useState(false);
  const [incompatibles, setIncompatibles] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState<{ url: string; numero: number } | null>(null);

  const cambiar = <K extends keyof PedidoAlta>(campo: K, valor: PedidoAlta[K]) => {
    setP((prev) => {
      const sig = { ...prev, [campo]: valor };
      if (campo === 'nombre' && !idTocado) sig.id = idDesdeNombre(String(valor));
      // El riesgo nunca queda por debajo del mínimo que exigen los datos.
      const min = riesgoMinimo(sig);
      const orden = { bajo: 0, medio: 1, alto: 2 } as const;
      if (orden[sig.riesgo] < orden[min]) sig.riesgo = min;
      return sig;
    });
  };

  const enviar = async () => {
    const invalido = validarAlta(p, null);
    if (invalido) return setError(invalido);
    const pares = parsearIncompatibles(incompatibles);
    if ('error' in pares) return setError(`Roles incompatibles. ${pares.error}`);
    setEnviando(true);
    setError(null);
    try {
      setListo(await api.pedirAlta({ ...p, objetivo: p.objetivo.trim(), nombre: p.nombre.trim(), rolesIncompatibles: pares.pares }));
    } catch (err) {
      if (err instanceof NoAutenticadoError) window.location.assign(URL_LOGIN);
      else setError(err instanceof ErrorApi || err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setEnviando(false);
    }
  };

  if (listo) {
    return (
      <Modal opened onClose={onCerrar} title="Pedido de alta enviado" size="lg" radius="lg">
        <Stack>
          <Text>
            Se abrió el pedido{' '}
            <Anchor href={listo.url} target="_blank" rel="noreferrer">
              #{listo.numero}
            </Anchor>
            . Sistemas revisa el riesgo y los datos; cuando lo apruebe, la plataforma crea el repositorio del módulo desde la plantilla
            y el módulo aparece solo en esta pantalla para que lo trabajes con la IA (quedás como responsable técnico). Los permisos
            para usarlo una vez publicado (ver o cargar datos) se asignan aparte.
          </Text>
          <Group justify="flex-end">
            <Button onClick={onCerrar}>Listo</Button>
          </Group>
        </Stack>
      </Modal>
    );
  }

  const min = riesgoMinimo(p);
  return (
    <Modal opened onClose={onCerrar} title="Nuevo módulo" size="xl" radius="lg">
      <Stack gap="md">
        <Text size="sm" c="pizarra.6">
          Contá qué necesitás. La plataforma arma la ficha del módulo y la manda a Sistemas para revisar. No se publica nada hasta que
          se aprueba.
        </Text>

        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label="Nombre" description="Cómo aparece en el menú" placeholder="Ej.: Solicitudes internas" value={p.nombre} onChange={(e) => cambiar('nombre', e.currentTarget.value)} maxLength={60} required />
          <TextInput
            label="Identificador"
            description="Se usa en la dirección y en el repositorio"
            value={p.id}
            onChange={(e) => {
              setIdTocado(true);
              cambiar('id', e.currentTarget.value.toLowerCase());
            }}
            maxLength={41}
            styles={{ input: { fontFamily: 'ui-monospace, Consolas, monospace' } }}
            required
          />
        </SimpleGrid>
        <Textarea label="Para qué sirve" placeholder="Qué problema resuelve y quién lo va a usar." value={p.objetivo} onChange={(e) => cambiar('objetivo', e.currentTarget.value)} maxLength={400} autosize minRows={2} required />

        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          <TextInput label="Área" placeholder="Ej.: Administración" value={p.area} onChange={(e) => cambiar('area', e.currentTarget.value)} maxLength={40} required />
          <TextInput label="Sección del menú" placeholder="Ej.: Administración" value={p.seccion} onChange={(e) => cambiar('seccion', e.currentTarget.value)} maxLength={40} required />
          <MultiSelect label="Empresas" data={[...EMPRESAS]} value={p.empresas} onChange={(v) => cambiar('empresas', v as PedidoAlta['empresas'])} required />
        </SimpleGrid>

        <TextInput
          label="Product Owner"
          description="Usuario de GitHub de quien decide qué hace el módulo. Vos quedás como responsable técnico."
          placeholder="usuario-de-github"
          value={p.productOwner}
          onChange={(e) => cambiar('productOwner', e.currentTarget.value.trim())}
          maxLength={39}
          required
        />

        <Text fw={600} size="sm" mt="xs">
          Datos y riesgo
        </Text>
        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          <Select
            label="Clasificación de los datos"
            value={p.clasificacion}
            onChange={(v) => v && cambiar('clasificacion', v as PedidoAlta['clasificacion'])}
            data={[
              { value: 'publica', label: 'Pública' },
              { value: 'interna', label: 'Interna' },
              { value: 'confidencial', label: 'Confidencial' },
              { value: 'restringida', label: 'Restringida' },
            ]}
            allowDeselect={false}
          />
          <Select
            label="Riesgo"
            description={min !== 'bajo' ? `Mínimo ${min} por los datos` : undefined}
            value={p.riesgo}
            onChange={(v) => v && cambiar('riesgo', v as PedidoAlta['riesgo'])}
            data={[
              { value: 'bajo', label: 'Bajo', disabled: min !== 'bajo' },
              { value: 'medio', label: 'Medio', disabled: min === 'alto' },
              { value: 'alto', label: 'Alto' },
            ]}
            allowDeselect={false}
          />
          <Select
            label="Criticidad"
            description="Qué pasa si deja de funcionar"
            value={p.criticidad}
            onChange={(v) => v && cambiar('criticidad', v as PedidoAlta['criticidad'])}
            data={[
              { value: 'baja', label: 'Baja: se puede esperar' },
              { value: 'media', label: 'Media: molesta' },
              { value: 'alta', label: 'Alta: frena la operación' },
            ]}
            allowDeselect={false}
          />
        </SimpleGrid>
        <Group gap="xl">
          <Checkbox label="Maneja datos personales" checked={p.datosPersonales} onChange={(e) => cambiar('datosPersonales', e.currentTarget.checked)} />
          <Switch label="En alcance SOX (información financiera)" checked={p.sox} onChange={(e) => cambiar('sox', e.currentTarget.checked)} />
        </Group>
        <TextInput
          label={p.sox ? 'Por qué está en alcance SOX' : 'Por qué no está en alcance SOX'}
          placeholder={p.sox ? 'Ej.: registra pagos a proveedores' : 'Ej.: no toca información financiera'}
          value={p.justificacionSox}
          onChange={(e) => cambiar('justificacionSox', e.currentTarget.value)}
          maxLength={200}
          required
        />
        <Textarea
          label="Roles incompatibles (opcional)"
          description="Roles que una misma persona no puede tener a la vez, por ejemplo quien carga un pago y quien lo aprueba. Uno por línea."
          placeholder="comercial + tesoreria"
          value={incompatibles}
          onChange={(e) => setIncompatibles(e.currentTarget.value)}
          autosize
          minRows={2}
          maxLength={1000}
          styles={{ input: { fontFamily: 'ui-monospace, Consolas, monospace' } }}
        />

        {error && <Alert color="red">{error}</Alert>}
        <Text size="xs" c="pizarra.6">
          La ficha se guarda en un repositorio público del piloto: no pongas emails, enlaces ni datos reales.
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button loading={enviando} onClick={() => void enviar()}>
            Enviar a Sistemas
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
