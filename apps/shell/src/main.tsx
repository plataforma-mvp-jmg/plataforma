import '@mantine/core/styles.css';
// Fuentes servidas desde el mismo origen (la CSP no permite fuentes externas).
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import './estilos.css';
import { MantineProvider } from '@mantine/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { tema } from './tema.js';

const raiz = document.getElementById('root');
if (raiz) {
  createRoot(raiz).render(
    <StrictMode>
      <MantineProvider theme={tema} forceColorScheme="light">
        <App />
      </MantineProvider>
    </StrictMode>,
  );
}
