import { toBcp47Locale, type AppLocale } from './i18n';
import type { BuiltinSoundId, BuiltinSoundMeta, EventType } from './types';

export const EVENT_TYPES: readonly EventType[] = [
  'gift',
  'follow',
  'share',
  'like',
  'chat',
  'subscribe',
  'join'
] as const;

export const BUILTIN_SOUNDS: readonly BuiltinSoundMeta[] = [
  { id: 'builtin:coin', name: 'Moneda', description: 'Ding-ding clásico de donación' },
  { id: 'builtin:chime', name: 'Campanilla', description: 'Arpegio suave para follows' },
  { id: 'builtin:pop', name: 'Pop', description: 'Un pop corto y limpio' },
  { id: 'builtin:sparkle', name: 'Destello', description: 'Chispas brillantes' },
  { id: 'builtin:horn', name: 'Fanfarria', description: 'Para regalos grandes' },
  { id: 'builtin:drum', name: 'Redoble', description: 'Redoble de tambor' }
] as const;

export const BUILTIN_IDS: readonly BuiltinSoundId[] = BUILTIN_SOUNDS.map((sound) => sound.id);

export const AUDIO_MIME_TYPES: Readonly<Record<string, string>> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm'
};

export const AUDIO_EXTENSIONS: ReadonlySet<string> = new Set(Object.keys(AUDIO_MIME_TYPES));

export const MAX_SOUND_BYTES = 30 * 1024 * 1024;

export const NIGHT_START_HOUR = 20;
export const NIGHT_END_HOUR = 7;

export function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function formatNumber(value: unknown, locale: AppLocale | string = 'es-ES'): string {
  return new Intl.NumberFormat(toBcp47Locale(locale)).format(Number(value) || 0);
}

export function formatBytes(bytes: unknown): string {
  const value = Number(bytes) || 0;
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function isSafeImageUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/assets/')) return true;
  if (typeof URL === 'function') {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }
  return /^https:\/\/[^\s]+$/i.test(trimmed);
}

export function isNightTime(date: Date = new Date()): boolean {
  const hour = date.getHours();
  return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR;
}

export function computeBaseRadius(value: unknown): number {
  const clamped = Math.max(1, Math.min(100_000, Number(value) || 1));
  const normalized = (clamped - 1) / 99_999;
  const inner = Math.pow(normalized, 0.6) * 8;
  return 11 + 89 * Math.tanh(inner);
}

export function computeGiftRadius(
  value: unknown,
  scale: unknown = 1.0,
  giftScale: unknown = 1.0
): number {
  const s = clampNumber(scale, 1.0, 0.1, 3.0);
  const gs = clampNumber(giftScale, 1.0, 0.1, 3.0);
  return computeBaseRadius(value) * s * gs;
}

export function normalizeGiftText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019`´]/g, "'")
    .replace(/\s+/g, ' ');
}

export function stripCoinSuffix(value: unknown): string {
  return normalizeGiftText(value).replace(/\s*\(\d+\)\s*$/, '');
}

export function stripTestSuffix(value: unknown): string {
  return stripCoinSuffix(value)
    .replace(/\s*(?:de\s+)?(?:prueba|teste)\s*$/i, '')
    .replace(/^(?:test|teste)\s+/i, '')
    .replace(/\s+(?:test|teste)\s*$/i, '');
}
