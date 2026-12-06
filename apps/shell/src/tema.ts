// Tema "Soft Glass Bento" (ADR 0026): paleta pizarra, Inter para texto y Manrope para títulos.
import { createTheme, type MantineColorsTuple } from '@mantine/core';

/** Paleta aprobada (#F4F6F9 · #FFFFFF · #DFE5EC · #94A3B8 · #334155 · #111827) extendida a 10 tonos. */
export const PIZARRA: MantineColorsTuple = [
  '#F4F6F9',
  '#E9EDF2',
  '#DFE5EC',
  '#C5CED9',
  '#94A3B8',
  '#64748B',
  '#475569',
  '#334155',
  '#1E293B',
  '#111827',
];

export const tema = createTheme({
  primaryColor: 'pizarra',
  // En oscuro el botón principal es claro; autoContrast elige el color del texto que se lee.
  primaryShade: { light: 9, dark: 1 },
  autoContrast: true,
  colors: { pizarra: PIZARRA },
  black: '#111827',
  fontFamily: "'Inter Variable', Inter, system-ui, sans-serif",
  headings: { fontFamily: "'Manrope Variable', Manrope, 'Inter Variable', sans-serif", fontWeight: '800' },
  defaultRadius: 'md',
  radius: { xs: '6px', sm: '8px', md: '12px', lg: '20px', xl: '24px' },
  shadows: {
    xs: '0 1px 2px rgba(17, 24, 39, 0.04)',
    sm: '0 1px 3px rgba(17, 24, 39, 0.06)',
    md: '0 12px 32px rgba(17, 24, 39, 0.08)',
    lg: '0 16px 40px rgba(17, 24, 39, 0.18)',
  },
  components: {
    Button: { defaultProps: { radius: 'md' } },
    NavLink: { defaultProps: { variant: 'subtle' } },
  },
});
