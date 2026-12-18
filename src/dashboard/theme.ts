// The five dashboard looks and the colour palette, exactly as specified (see docs/dashboard.md).
export type StyleName = 'glass' | 'calm' | 'editorial' | 'night' | 'kinetic';
export type ColourName = 'ocean' | 'alpine' | 'forest' | 'sunrise' | 'berry' | 'earth' | 'mono' | 'bold' | 'tarin';

export const STYLE_LIST: { id: StyleName; label: string; text: string }[] = [
  { id: 'glass', label: 'Glass', text: 'Photo behind everything, frosted cards, white text' },
  { id: 'calm', label: 'Calm', text: 'Warm cream page, white cards, soft shadows' },
  { id: 'editorial', label: 'Editorial', text: 'Paper, serif headings, thin rules, one photo' },
  { id: 'night', label: 'Night', text: 'Dark page, deep grey cards' },
  { id: 'kinetic', label: 'Kinetic', text: 'White page, heavy lines, the biggest numbers' },
];

/** Main colour on a light page / on a dark page. */
export const COLOURS: Record<ColourName, { label: string; light: string; dark: string }> = {
  ocean: { label: 'Ocean', light: '#0091A8', dark: '#22C3D6' },
  alpine: { label: 'Alpine', light: '#1F4FB8', dark: '#5B8CFF' },
  forest: { label: 'Forest', light: '#22893A', dark: '#3DBE5A' },
  sunrise: { label: 'Sunrise', light: '#E2462B', dark: '#FF6A45' },
  berry: { label: 'Berry', light: '#B5267E', dark: '#F04DA6' },
  earth: { label: 'Earth', light: '#A8521F', dark: '#E07A3C' },
  mono: { label: 'Mono', light: '#161616', dark: '#F2F2F2' },
  bold: { label: 'Bold', light: '#E0201B', dark: '#FF3B30' },
  tarin: { label: 'Standard blue', light: '#2E6BFF', dark: '#6B93FF' },
};

export const isDark = (s: StyleName) => s === 'glass' || s === 'night';

export interface Theme {
  style: StyleName; dark: boolean; accent: string; accent2: string;
  /** Main chart colour: white on Glass, the accent elsewhere. */
  ink: string;
  text: string; muted: string; line: string; grid: string; chartLine: number; barRadius: number;
}

/** CSS variables and chart settings for a style + colours. */
export function theme(style: StyleName, accent: ColourName, accent2: ColourName | null): Theme {
  const dark = isDark(style);
  const a = COLOURS[accent] ?? COLOURS.tarin;
  const b = accent2 ? COLOURS[accent2] : null;
  // Glass: bars, rings and lines are white; the accent marks the one thing that matters.
  const acc = style === 'glass' && accent === 'tarin' ? '#6B93FF' : dark ? a.dark : a.light;
  const base = {
    glass: { text: '#FFFFFF', muted: 'rgba(255,255,255,.72)', line: 'rgba(255,255,255,.18)', grid: 'rgba(255,255,255,.14)', chartLine: 2, barRadius: 4 },
    calm: { text: '#161616', muted: '#6B6A66', line: '#E2DFD8', grid: '#E2DFD8', chartLine: 2, barRadius: 4 },
    editorial: { text: '#161616', muted: '#6B6A66', line: '#D9D5CC', grid: '#E2DFD8', chartLine: 1.5, barRadius: 1 },
    night: { text: '#F2F0EC', muted: '#A3A19C', line: '#34363A', grid: '#2A2C2F', chartLine: 2, barRadius: 4 },
    kinetic: { text: '#0A0A0A', muted: '#55554F', line: '#D4D4D0', grid: '#DADAD6', chartLine: 3, barRadius: 0 },
  }[style];
  const second = b ? (dark ? b.dark : b.light) : style === 'glass' ? '#FFFFFF' : base.muted;
  return { style, dark, accent: acc, ink: style === 'glass' ? '#FFFFFF' : acc, accent2: style === 'glass' && !b ? 'rgba(255,255,255,.85)' : second, ...base };
}

/** Status colours: green, amber and red only ever mean status. */
export const STATUS = { good: '#2E9E5B', warn: '#D99A1E', bad: '#D2453A' } as const;
