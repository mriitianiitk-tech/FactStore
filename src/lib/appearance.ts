export type AccentTheme = 'indigo' | 'emerald' | 'blue' | 'amber' | 'rose' | 'violet';
export type GrayTonePreset = 'slate' | 'zinc' | 'stone' | 'black';
export type FontSizePreset = 'sm' | 'md' | 'lg';
export type DensityPreset = 'compact' | 'comfortable';
export type FontFamilyPreset = 'sans' | 'mono';

export interface AppearanceSettings {
  theme: 'dark' | 'light';
  grayTone: GrayTonePreset;
  /** Offset added to dark surface RGB channels (-15 = deeper black, 0 = default, +40 = softer charcoal). */
  darkLightness: number;
  accent: AccentTheme;
  fontSize: FontSizePreset;
  density: DensityPreset;
  fontFamily: FontFamilyPreset;
}

export const APPEARANCE_KEY = 'fact_store_appearance_v1';
export const LEGACY_THEME_KEY = 'fact_store_theme_v1';

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'dark',
  grayTone: 'slate',
  darkLightness: 0,
  accent: 'indigo',
  fontSize: 'md',
  density: 'comfortable',
  fontFamily: 'sans',
};

export const ACCENT_PRESETS: Array<{ id: AccentTheme; label: string; swatch: string }> = [
  { id: 'indigo', label: 'Indigo', swatch: '#4f46e5' },
  { id: 'emerald', label: 'Emerald', swatch: '#059669' },
  { id: 'blue', label: 'Blue', swatch: '#2563eb' },
  { id: 'amber', label: 'Amber', swatch: '#d97706' },
  { id: 'rose', label: 'Rose', swatch: '#e11d48' },
  { id: 'violet', label: 'Violet', swatch: '#7c3aed' },
];

export const GRAY_TONE_PRESETS: Array<{ id: GrayTonePreset; label: string; swatch: string }> = [
  { id: 'slate', label: 'Slate', swatch: '#0f172a' },
  { id: 'zinc', label: 'Zinc', swatch: '#18181b' },
  { id: 'stone', label: 'Stone', swatch: '#1c1917' },
  { id: 'black', label: 'OLED', swatch: '#000000' },
];

const DARK_SURFACE_BASES: Record<GrayTonePreset, Record<string, [number, number, number]>> = {
  slate: {
    '950': [2, 6, 23],
    '900': [15, 23, 42],
    '800': [30, 41, 59],
    '700': [51, 65, 85],
    '600': [71, 85, 105],
  },
  zinc: {
    '950': [9, 9, 11],
    '900': [24, 24, 27],
    '800': [39, 39, 42],
    '700': [63, 63, 70],
    '600': [82, 82, 91],
  },
  stone: {
    '950': [12, 10, 9],
    '900': [28, 25, 23],
    '800': [41, 37, 36],
    '700': [68, 64, 60],
    '600': [87, 83, 78],
  },
  black: {
    '950': [0, 0, 0],
    '900': [12, 12, 12],
    '800': [28, 28, 28],
    '700': [48, 48, 48],
    '600': [78, 78, 78],
  },
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function applyDarkLightness(settings: AppearanceSettings): void {
  const root = document.documentElement;
  const keys = ['950', '900', '800', '700', '600'];

  if (settings.theme !== 'dark' || settings.darkLightness === 0) {
    for (const k of keys) {
      root.style.removeProperty(`--slate-${k}`);
    }
    return;
  }

  const base = DARK_SURFACE_BASES[settings.grayTone];
  const delta = settings.darkLightness;
  for (const k of keys) {
    const [r, g, b] = base[k];
    root.style.setProperty(
      `--slate-${k}`,
      `${clampByte(r + delta)} ${clampByte(g + delta)} ${clampByte(b + delta)}`
    );
  }
}

export function loadAppearance(): AppearanceSettings {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
      const rawLightness = typeof parsed.darkLightness === 'number' ? parsed.darkLightness : 0;
      return {
        theme:
          parsed.theme === 'light' || parsed.theme === 'dark'
            ? parsed.theme
            : DEFAULT_APPEARANCE.theme,
        grayTone: GRAY_TONE_PRESETS.some((p) => p.id === parsed.grayTone)
          ? (parsed.grayTone as GrayTonePreset)
          : DEFAULT_APPEARANCE.grayTone,
        darkLightness: Math.max(-20, Math.min(50, rawLightness)),
        accent: ACCENT_PRESETS.some((p) => p.id === parsed.accent)
          ? (parsed.accent as AccentTheme)
          : DEFAULT_APPEARANCE.accent,
        fontSize:
          parsed.fontSize === 'sm' || parsed.fontSize === 'md' || parsed.fontSize === 'lg'
            ? parsed.fontSize
            : DEFAULT_APPEARANCE.fontSize,
        density:
          parsed.density === 'compact' || parsed.density === 'comfortable'
            ? parsed.density
            : DEFAULT_APPEARANCE.density,
        fontFamily:
          parsed.fontFamily === 'sans' || parsed.fontFamily === 'mono'
            ? parsed.fontFamily
            : DEFAULT_APPEARANCE.fontFamily,
      };
    }

    const legacyTheme = localStorage.getItem(LEGACY_THEME_KEY);
    if (legacyTheme === 'light' || legacyTheme === 'dark') {
      return { ...DEFAULT_APPEARANCE, theme: legacyTheme };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_APPEARANCE;
}

export function saveAppearance(settings: AppearanceSettings): void {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(settings));
    localStorage.setItem(LEGACY_THEME_KEY, settings.theme);
  } catch {
    // ignore storage errors
  }
}

export function applyAppearance(settings: AppearanceSettings): void {
  const root = document.documentElement;
  if (settings.theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.setAttribute('data-gray-tone', settings.grayTone);
  root.setAttribute('data-accent', settings.accent);
  root.setAttribute('data-font-size', settings.fontSize);
  root.setAttribute('data-density', settings.density);
  root.setAttribute('data-font-family', settings.fontFamily);
  applyDarkLightness(settings);
}
