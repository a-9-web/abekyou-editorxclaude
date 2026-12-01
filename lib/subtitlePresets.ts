/**
 * 字幕プリセット定義
 * 商用利用可能なGoogle Fontsを使用したモダンな字幕スタイル
 */

import { Subtitle } from '@/src/types';

export interface SubtitlePreset {
  id: string;
  name: string;
  description: string;
  thumbnail?: string;
  style: Partial<Omit<Subtitle, 'id' | 'text' | 'startTime' | 'endTime'>>;
}

// 利用可能なフォント一覧
export const AVAILABLE_FONTS = [
  { value: 'Noto Sans JP', label: 'Noto Sans JP (Japanese support)', variable: 'var(--font-noto-sans-jp)' },
  { value: 'Inter', label: 'Inter (modern, clean)', variable: 'var(--font-inter)' },
  { value: 'Roboto', label: 'Roboto (versatile)', variable: 'var(--font-roboto)' },
  { value: 'Poppins', label: 'Poppins (pop, friendly)', variable: 'var(--font-poppins)' },
  { value: 'system-ui', label: 'System UI (system font)', variable: 'system-ui' },
  { value: 'sans-serif', label: 'Sans Serif (default)', variable: 'sans-serif' },
] as const;

// Six modern subtitle presets (do not affect position/alignment)
export const SUBTITLE_PRESETS: SubtitlePreset[] = [
  {
    id: 'modern-minimal',
    name: 'Modern Minimal',
    description: 'White text on a translucent background — simple style',
    style: {
      fontSize: 32,
      color: '#FFFFFF',
      backgroundColor: 'rgba(0, 0, 0, 0.7)',
      fontFamily: 'Inter',
      textShadow: '0 2px 4px rgba(0, 0, 0, 0.3)',
      borderColor: undefined,
      borderWidth: 0,
      letterSpacing: '0.02em',
      lineHeight: 1.5,
      textTransform: 'none',
    },
  },
  {
    id: 'bold-impact',
    name: 'Bold Impact',
    description: 'White text with black outline — strong presence',
    style: {
      fontSize: 38,
      color: '#FFFFFF',
      backgroundColor: undefined,
      fontFamily: 'Poppins',
      textShadow: '0 0 8px rgba(0, 0, 0, 0.9), 0 0 16px rgba(0, 0, 0, 0.7)',
      borderColor: '#000000',
      borderWidth: 3,
      letterSpacing: '0.03em',
      lineHeight: 1.4,
      textTransform: 'none',
    },
  },
  {
    id: 'neon-glow',
    name: 'Neon Glow',
    description: 'Eye-catching style with a glowing effect',
    style: {
      fontSize: 36,
      color: '#00FFFF',
      backgroundColor: undefined,
      fontFamily: 'Inter',
      textShadow: '0 0 10px rgba(0, 255, 255, 0.8), 0 0 20px rgba(0, 255, 255, 0.5), 0 0 30px rgba(0, 255, 255, 0.3)',
      borderColor: undefined,
      borderWidth: 0,
      letterSpacing: '0.05em',
      lineHeight: 1.3,
      textTransform: 'none',
    },
  },
  {
    id: 'soft-elegant',
    name: 'Soft Elegant',
    description: 'Refined style with soft shadows',
    style: {
      fontSize: 30,
      color: '#F5F5F5',
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      fontFamily: 'Noto Sans JP',
      textShadow: '0 2px 6px rgba(0, 0, 0, 0.4)',
      borderColor: undefined,
      borderWidth: 0,
      letterSpacing: '0.06em',
      lineHeight: 1.6,
      textTransform: 'none',
    },
  },
  {
    id: 'vibrant-pop',
    name: 'Vibrant Pop',
    description: 'Playful style with bright colors',
    style: {
      fontSize: 34,
      color: '#FFD700',
      backgroundColor: undefined,
      fontFamily: 'Poppins',
      textShadow: '0 0 8px rgba(255, 0, 150, 0.8), 0 4px 8px rgba(0, 0, 0, 0.5)',
      borderColor: '#FF1493',
      borderWidth: 2,
      letterSpacing: '0.04em',
      lineHeight: 1.4,
      textTransform: 'none',
    },
  },
  {
    id: 'clean-pro',
    name: 'Clean Pro',
    description: 'Professional-looking style',
    style: {
      fontSize: 32,
      color: '#FFFFFF',
      backgroundColor: 'rgba(20, 20, 20, 0.85)',
      fontFamily: 'Roboto',
      textShadow: 'none',
      borderColor: undefined,
      borderWidth: 0,
      letterSpacing: '0.01em',
      lineHeight: 1.5,
      textTransform: 'none',
    },
  },
];

/**
 * プリセットを字幕に適用するヘルパー関数
 */
export function applyPresetToSubtitle(
  subtitle: Subtitle,
  preset: SubtitlePreset
): Subtitle {
  return {
    ...subtitle,
    ...preset.style,
  };
}

/**
 * プリセットIDからプリセットを取得
 */
export function getPresetById(presetId: string): SubtitlePreset | undefined {
  return SUBTITLE_PRESETS.find((preset) => preset.id === presetId);
}

/**
 * フォント名からフォント情報を取得
 */
export function getFontByValue(fontValue: string) {
  return AVAILABLE_FONTS.find((font) => font.value === fontValue);
}



/**
 * Studio channel styles are distinct from the six original Abekyo editor
 * presets above. Retain those old exports for existing saved editor projects.
 */
export const CHANNEL_SUBTITLE_PRESETS = [
  { id: 'highlight', label: 'Channel Highlight (Bold + Accent Glow)' },
  { id: 'documentary', label: 'Clean Minimal Documentary' },
  { id: 'pop-box', label: 'High-Retention Pop Box' },
  { id: 'impact', label: 'Hormozi / Impact Karaoke' },
] as const;
export type ChannelSubtitlePresetId = (typeof CHANNEL_SUBTITLE_PRESETS)[number]['id'];

export interface ChannelSubtitleSettings {
  preset: ChannelSubtitlePresetId;
  accentColor: string;
  baseColor: string;
  fontSize: number;
  boxOpacity: number;
}

export const CHANNEL_SUBTITLE_DEFAULT_KEY = 'abekyo.studio.subtitle.channel-default.v1';
export const DEFAULT_CHANNEL_SUBTITLES: Readonly<ChannelSubtitleSettings> = {
  preset: 'highlight', accentColor: '#a5b4fc', baseColor: '#ffffff',
  fontSize: 4.1, boxOpacity: 0.68,
};

const HEX_RGB = /^#[0-9a-fA-F]{6}$/;
export const validHex = (value: unknown): value is string =>
  typeof value === 'string' && HEX_RGB.test(value);

export function normalizeChannelSubtitles(value: unknown): ChannelSubtitleSettings {
  const data = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<ChannelSubtitleSettings> : {};
  const preset = CHANNEL_SUBTITLE_PRESETS.some(option => option.id === data.preset)
    ? data.preset! : DEFAULT_CHANNEL_SUBTITLES.preset;
  return {
    preset,
    accentColor: validHex(data.accentColor) ? data.accentColor : DEFAULT_CHANNEL_SUBTITLES.accentColor,
    baseColor: validHex(data.baseColor) ? data.baseColor : DEFAULT_CHANNEL_SUBTITLES.baseColor,
    fontSize: typeof data.fontSize === 'number' && Number.isFinite(data.fontSize)
      ? Math.min(12, Math.max(1.5, data.fontSize)) : DEFAULT_CHANNEL_SUBTITLES.fontSize,
    boxOpacity: typeof data.boxOpacity === 'number' && Number.isFinite(data.boxOpacity)
      ? Math.min(1, Math.max(0, data.boxOpacity)) : DEFAULT_CHANNEL_SUBTITLES.boxOpacity,
  };
}
export function hexToRgb(value: string): [number,number,number] {
  const safe = validHex(value) ? value : '#ffffff';
  return [1,3,5].map(i => parseInt(safe.slice(i,i+2),16)) as [number,number,number];
}
export function rgbaFromHex(hex: string, opacity: number): string {
  const [r,g,b] = hexToRgb(hex);
  return 'rgba(' + [r,g,b,Math.round(Math.max(0,Math.min(1,opacity))*100)/100].join(',') + ')';
}
export function contrastOnAccent(hex: string): '#111827' | '#ffffff' {
  const [r,g,b] = hexToRgb(hex);
  const convert = (n: number) => {
    const x = n / 255;
    return x <= 0.04045 ? x / 12.92 : ((x+0.055)/1.055)**2.4;
  };
  const luminance = 0.2126*convert(r)+0.7152*convert(g)+0.0722*convert(b);
  return luminance > 0.18 ? '#111827' : '#ffffff';
}

/** Apply a channel design without destroying timecodes, word boundaries, text,
 * scene ID, manually edited subtitle position or advanced-editor timing. */
export function applyChannelSubtitleSettings(
  subtitles: readonly Subtitle[], settings: ChannelSubtitleSettings,
): Subtitle[] {
  const safe = normalizeChannelSubtitles(settings);
  return subtitles.map(sub => ({
    ...sub,
    channelPreset: safe.preset,
    accentColor: safe.accentColor,
    color: safe.baseColor,
    fontSize: safe.fontSize,
    fontSizePercent: safe.fontSize,
    boxOpacity: safe.boxOpacity,
    fontWeight: safe.preset === 'impact' ? 900 : safe.preset === 'documentary' ? 600 : 700,
    textTransform: safe.preset === 'impact' ? 'uppercase' : 'none',
    textShadow: safe.preset === 'impact' ? '0 2px 1px #000, 0 3px 8px rgba(0,0,0,0.9)'
      : safe.preset === 'documentary' ? '0 1px 2px rgba(0,0,0,0.75)'
      : '0 2px 9px rgba(0,0,0,0.85)',
    borderColor: safe.preset === 'impact' ? '#080808' : undefined,
    borderWidth: safe.preset === 'impact' ? 2.5 : 0,
    backgroundColor: safe.preset === 'documentary' || safe.preset === 'highlight'
      ? rgbaFromHex('#111827',safe.boxOpacity) : 'transparent',
  }));
}


/** Separate cross-project channel defaults from the current Studio project's draft. */
export function saveChannelSubtitleDefault(
  storage: Pick<Storage, 'setItem'>,
  settings: ChannelSubtitleSettings,
): void {
  storage.setItem(CHANNEL_SUBTITLE_DEFAULT_KEY, JSON.stringify(normalizeChannelSubtitles(settings)));
}
export function readChannelSubtitleDefault(
  storage: Pick<Storage, 'getItem'>,
): ChannelSubtitleSettings | null {
  try {
    const raw = storage.getItem(CHANNEL_SUBTITLE_DEFAULT_KEY);
    return raw ? normalizeChannelSubtitles(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}
