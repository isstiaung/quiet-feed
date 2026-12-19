/**
 * The app's colours, in a light and a dark set. The screens follow the
 * phone's setting. Kept free of React so the tests can check every pair of
 * text and background for contrast.
 */
export type Scheme = 'light' | 'dark';

export interface Theme {
  scheme: Scheme;
  /** Behind everything. */
  bg: string;
  /** Rows, headers and buttons. */
  surface: string;
  /** Fields, and the track behind the site switcher. */
  sunken: string;
  text: string;
  /** Descriptions and hints. */
  muted: string;
  placeholder: string;
  line: string;
  lineSoft: string;
  /** Filled controls: the switch when on, the main button. */
  accent: string;
  /** Text and icons on top of `accent`. */
  onAccent: string;
  /** Accent-coloured text on `bg` or `surface`: headings, links. */
  accentText: string;
  danger: string;
  /** The switch's track when off. */
  trackOff: string;
  thumb: string;
}

const LIGHT: Theme = {
  scheme: 'light',
  bg: '#f6f6f4',
  surface: '#ffffff',
  sunken: '#eeeeeb',
  text: '#1f1f1f',
  muted: '#636363',
  placeholder: '#666666',
  line: '#dbdbd8',
  lineSoft: '#ebebe8',
  accent: '#0f766e',
  onAccent: '#ffffff',
  accentText: '#0f766e',
  danger: '#b42318',
  trackOff: '#b8b8b8',
  thumb: '#ffffff',
};

const DARK: Theme = {
  scheme: 'dark',
  bg: '#121214',
  surface: '#1c1c1f',
  sunken: '#2a2a2e',
  text: '#f3f3f3',
  muted: '#a9a9ae',
  placeholder: '#9a9aa0',
  line: '#38383d',
  lineSoft: '#2a2a2e',
  accent: '#14b8a6',
  onAccent: '#04211e',
  accentText: '#5eead4',
  danger: '#ff8f80',
  trackOff: '#5a5a60',
  thumb: '#ffffff',
};

export function themeFor(scheme: string | null | undefined): Theme {
  return scheme === 'dark' ? DARK : LIGHT;
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG contrast between two #rrggbb colours: 1 (none) to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Every pair of text and background the screens use. */
export function textPairs(t: Theme): Array<[string, string, string]> {
  return [
    ['text on bg', t.text, t.bg],
    ['text on surface', t.text, t.surface],
    ['text on sunken', t.text, t.sunken],
    ['muted on bg', t.muted, t.bg],
    ['muted on surface', t.muted, t.surface],
    ['placeholder on sunken', t.placeholder, t.sunken],
    ['accent text on bg', t.accentText, t.bg],
    ['accent text on surface', t.accentText, t.surface],
    ['text on accent', t.onAccent, t.accent],
    ['danger on surface', t.danger, t.surface],
  ];
}
