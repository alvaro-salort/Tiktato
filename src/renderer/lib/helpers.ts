import { getBuiltinSoundMeta, t, type AppLocale } from '../../shared/i18n';
import type {
  AlertRule,
  AppState,
  EventType,
  FishCategory,
  FishFavoriteVoice,
  FishVoice,
  GiftCatalogItem,
  PlayableSound,
  ResolvedTheme,
  SoundFile,
  ThemePreference,
  TikTokStatus,
  TtsConfig,
  TtsVoiceProvider
} from '../../shared/types';
import {
  BUILTIN_SOUNDS,
  isNightTime,
  normalizeGiftText,
  stripCoinSuffix,
  stripTestSuffix
} from '../../shared/utils';

export const THEME_STORAGE_KEY = 'tiktato.theme';
export const TAB_STORAGE_KEY = 'tiktato.tab';
export const PLATFORM_STORAGE_KEY = 'tiktato.platform';
export const LANG_STORAGE_KEY = 'tiktato.lang';
export const MAX_FISH_FAVORITES = 100;

export type BroadcastPlatform = 'studio' | 'obs';

export function readSavedPlatform(): BroadcastPlatform {
  try {
    const raw = localStorage.getItem(PLATFORM_STORAGE_KEY);
    if (raw === 'studio' || raw === 'obs') return raw;
  } catch {
    // Ignored.
  }
  return 'studio';
}

export function storeSavedPlatform(platform: BroadcastPlatform): void {
  try {
    localStorage.setItem(PLATFORM_STORAGE_KEY, platform);
  } catch {
    // Ignored.
  }
}

export const FEATURED_GIFT_IDS: readonly string[] = [
  '5655',
  '15232',
  '6064',
  '7032',
  '6247',
  '7934',
  '5487',
  '11046'
];

export const EVENT_LABELS: Readonly<Record<EventType, string>> = {
  gift: 'Regalo',
  follow: 'Follow',
  share: 'Share',
  like: 'Like',
  chat: 'Chat',
  subscribe: 'Suscripción',
  join: 'Entrada'
};

export interface QuickRuleTemplate {
  type: EventType;
  label: string;
  description: string;
  icon: 'gift' | 'follow' | 'share';
  soundId: string;
}

export const QUICK_RULES: readonly QuickRuleTemplate[] = [
  {
    type: 'gift',
    label: 'Otros regalos',
    description: 'Si no tienen sonido propio',
    icon: 'gift',
    soundId: 'builtin:coin'
  },
  {
    type: 'follow',
    label: 'Follows',
    description: 'Nuevos seguidores',
    icon: 'follow',
    soundId: 'builtin:chime'
  },
  {
    type: 'share',
    label: 'Shares',
    description: 'Comparten tu directo',
    icon: 'share',
    soundId: 'builtin:pop'
  }
];

export const FISH_CATEGORY_TABS: readonly { id: FishCategory; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'favorites', label: 'Favoritas' },
  { id: 'everyday', label: 'Cotidianas' },
  { id: 'characters', label: 'Personajes' },
  { id: 'celebrities', label: 'Celebridades' },
  { id: 'accents', label: 'Acentos' },
  { id: 'singing', label: 'Canto' },
  { id: 'self', label: 'Mis voces' }
];

export const FISH_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  all: 'Todas',
  favorites: 'Favorita',
  everyday: 'Cotidiana',
  characters: 'Personaje',
  celebrities: 'Celebridad',
  accents: 'Acento',
  singing: 'Canto',
  self: 'Propia'
};

export function safeRendererImageUrl(url: unknown): string {
  const raw = String(url ?? '').trim();
  if (!raw || raw.startsWith('//') || raw.includes('\\')) return '';

  if (!raw.includes(':')) {
    if (raw.includes('..') || raw.includes('//')) return '';
    return /^\/?[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(raw) ? raw : '';
  }

  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return parsed.href;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return parsed.href;
    }
    return '';
  } catch {
    return '';
  }
}

export function getEventLabels(locale: AppLocale = 'es'): Readonly<Record<EventType, string>> {
  return {
    gift: t(locale, 'event.gift'),
    follow: t(locale, 'event.follow'),
    share: t(locale, 'event.share'),
    like: t(locale, 'event.like'),
    chat: t(locale, 'event.chat'),
    subscribe: t(locale, 'event.subscribe'),
    join: t(locale, 'event.join')
  };
}

export function getQuickRules(locale: AppLocale = 'es'): readonly QuickRuleTemplate[] {
  return [
    {
      type: 'gift',
      label: t(locale, 'sounds.quick.gift.label'),
      description: t(locale, 'sounds.quick.gift.desc'),
      icon: 'gift',
      soundId: 'builtin:coin'
    },
    {
      type: 'follow',
      label: t(locale, 'sounds.quick.follow.label'),
      description: t(locale, 'sounds.quick.follow.desc'),
      icon: 'follow',
      soundId: 'builtin:chime'
    },
    {
      type: 'share',
      label: t(locale, 'sounds.quick.share.label'),
      description: t(locale, 'sounds.quick.share.desc'),
      icon: 'share',
      soundId: 'builtin:pop'
    }
  ];
}

export function getFishCategoryTabs(
  locale: AppLocale = 'es'
): readonly { id: FishCategory; label: string }[] {
  return [
    { id: 'all', label: t(locale, 'tts.fish.cat.all') },
    { id: 'favorites', label: t(locale, 'tts.fish.cat.favorites') },
    { id: 'everyday', label: t(locale, 'tts.fish.cat.everyday') },
    { id: 'characters', label: t(locale, 'tts.fish.cat.characters') },
    { id: 'celebrities', label: t(locale, 'tts.fish.cat.celebrities') },
    { id: 'accents', label: t(locale, 'tts.fish.cat.accents') },
    { id: 'singing', label: t(locale, 'tts.fish.cat.singing') },
    { id: 'self', label: t(locale, 'tts.fish.cat.self') }
  ];
}

export function getFishCategoryLabels(locale: AppLocale = 'es'): Readonly<Record<string, string>> {
  return {
    all: t(locale, 'tts.fish.cat.all'),
    favorites: t(locale, 'tts.fish.cat.favoritesSingular'),
    everyday: t(locale, 'tts.fish.cat.everydaySingular'),
    characters: t(locale, 'tts.fish.cat.charactersSingular'),
    celebrities: t(locale, 'tts.fish.cat.celebritiesSingular'),
    accents: t(locale, 'tts.fish.cat.accentsSingular'),
    singing: t(locale, 'tts.fish.cat.singing'),
    self: t(locale, 'tts.fish.cat.selfSingular')
  };
}

export function getSoundDisplayName(
  soundId: string | undefined,
  customSounds: readonly SoundFile[] = [],
  locale: AppLocale = 'es'
): string {
  if (!soundId) return t(locale, 'common.noSound');
  if (soundId.startsWith('builtin:')) {
    const builtin = getBuiltinSoundMeta(soundId, locale);
    return builtin ? builtin.name : soundId.replace('builtin:', '');
  }
  return customSounds.find((sound) => sound.id === soundId)?.name || t(locale, 'common.deletedFile');
}

export function resolveClientSound(
  soundId: string | undefined,
  customSounds: readonly SoundFile[] = [],
  locale: AppLocale = 'es'
): PlayableSound | null {
  const id = String(soundId || 'builtin:coin');
  if (id.startsWith('builtin:')) {
    const builtin = getBuiltinSoundMeta(id, locale) || BUILTIN_SOUNDS.find((item) => item.id === id);
    return {
      id,
      name: builtin ? builtin.name : id.replace('builtin:', ''),
      kind: 'builtin',
      key: id.replace('builtin:', '')
    };
  }
  const custom = customSounds.find((item) => item.id === id);
  if (!custom) return null;
  return {
    id: custom.id,
    name: custom.name,
    kind: 'file',
    url: custom.url
  };
}

export function defaultSoundForNewGiftRule(customSounds: readonly SoundFile[] = []): string {
  if (customSounds.length > 0) return customSounds[customSounds.length - 1].id;
  return 'builtin:sparkle';
}

export function findCatalogGift(
  gifts: readonly GiftCatalogItem[],
  query: { giftId?: string; giftName?: string } = {}
): GiftCatalogItem | null {
  if (query.giftId) {
    const byId = gifts.find((item) => String(item.id) === String(query.giftId));
    if (byId) return byId;
  }
  const normalized = stripCoinSuffix(query.giftName);
  if (!normalized) return null;
  const testStripped = stripTestSuffix(query.giftName);
  return (
    gifts.find((item) => {
      const es = stripCoinSuffix(item.name);
      const en = stripCoinSuffix(item.nameEn);
      const pt = stripCoinSuffix(item.namePt || '');
      return (
        es === normalized ||
        en === normalized ||
        (Boolean(pt) && pt === normalized) ||
        (Boolean(testStripped) &&
          (es === testStripped || en === testStripped || (Boolean(pt) && pt === testStripped)))
      );
    }) || null
  );
}

export function getSpecificGiftRules(rules: readonly AlertRule[]): AlertRule[] {
  return rules
    .filter((rule) => rule.eventType === 'gift' && Boolean(rule.giftId || rule.giftName))
    .sort((left, right) => (left.order || 0) - (right.order || 0));
}

export function findGeneralRule(rules: readonly AlertRule[], type: EventType): AlertRule | null {
  if (type === 'gift') {
    return rules.find((rule) => rule.eventType === 'gift' && !rule.giftName && !rule.giftId) || null;
  }
  return rules.find((rule) => rule.eventType === type) || null;
}

export function getExtraGeneralRules(rules: readonly AlertRule[]): AlertRule[] {
  const primaryIds = new Set<string>();
  for (const item of QUICK_RULES) {
    const found = findGeneralRule(rules, item.type);
    if (found) primaryIds.add(found.id);
  }
  return rules
    .filter((rule) => {
      if (primaryIds.has(rule.id)) return false;
      if (rule.eventType === 'gift' && (rule.giftId || rule.giftName)) return false;
      return true;
    })
    .sort((left, right) => (left.order || 0) - (right.order || 0));
}

export function findRuleForCatalogGift(
  rules: readonly AlertRule[],
  gift: GiftCatalogItem | null | undefined
): AlertRule | null {
  if (!gift) return null;
  const specific = getSpecificGiftRules(rules);
  if (gift.id) {
    const byId = specific.find((rule) => rule.giftId && String(rule.giftId) === String(gift.id));
    if (byId) return byId;
  }
  const targets = new Set(
    [
      stripCoinSuffix(gift.name),
      stripCoinSuffix(gift.nameEn),
      stripCoinSuffix(gift.namePt || ''),
      stripTestSuffix(gift.name),
      stripTestSuffix(gift.nameEn),
      stripTestSuffix(gift.namePt || '')
    ].filter(Boolean)
  );
  if (targets.size === 0) return null;
  return (
    specific.find((rule) => {
      if (rule.giftId) return false;
      const byName = stripCoinSuffix(rule.giftName);
      const byTest = stripTestSuffix(rule.giftName);
      return (Boolean(byName) && targets.has(byName)) || (Boolean(byTest) && targets.has(byTest));
    }) || null
  );
}

export function getFeaturedGiftsWithConfigured(
  gifts: readonly GiftCatalogItem[],
  rules: readonly AlertRule[]
): GiftCatalogItem[] {
  const list: GiftCatalogItem[] = [];
  for (const id of FEATURED_GIFT_IDS) {
    const found = gifts.find((item) => String(item.id) === id);
    if (found) list.push(found);
  }
  for (const rule of getSpecificGiftRules(rules)) {
    let gift: GiftCatalogItem | null = null;
    if (rule.giftId) {
      gift = gifts.find((item) => String(item.id) === String(rule.giftId)) || null;
    }
    if (!gift && rule.giftName) {
      gift = findCatalogGift(gifts, { giftName: rule.giftName });
    }
    if (!gift) {
      gift = {
        id: rule.giftId || `custom_${rule.id}`,
        name: rule.giftName || 'Regalo',
        nameEn: '',
        imageUrl: rule.giftImageUrl || '',
        coins: rule.minCoins || 1,
        popular: false
      };
    }
    const already = list.some(
      (item) => String(item.id) === String(gift!.id) || item.name === gift!.name
    );
    if (!already) list.push(gift);
  }
  return list;
}

export function cleanGiftDisplayName(name: string): string {
  return String(name || '').replace(/\s*\(\d+\)\s*$/, '').trim();
}

export function getResolvedTtsProvider(tts?: Partial<TtsConfig> | null): TtsVoiceProvider {
  const voiceId = String(tts?.voiceId || '').trim();
  if (tts?.voiceProvider === 'fish' || voiceId.startsWith('fish:')) {
    return 'fish';
  }
  return 'local';
}

export function getResolvedVoiceId(tts?: Partial<TtsConfig> | null): string {
  const raw = String(tts?.voiceId || '').trim();
  if (!raw || raw.startsWith('google:')) {
    return 'local';
  }
  return raw;
}

export function parseFishReferenceInput(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(
    /fish\.audio\/(?:(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?m\/|[^?#]*[?&]modelId=)([a-zA-Z0-9_-]{8,64})/i
  );
  const candidate = urlMatch
    ? urlMatch[1]
    : trimmed.startsWith('fish:')
      ? trimmed.slice(5).trim()
      : trimmed;
  return /^[a-zA-Z0-9_-]{8,64}$/.test(candidate) ? candidate : '';
}

export function fishInitials(name: string): string {
  const words = String(name || 'FA')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]+/, ''))
    .filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return String(words[0] || 'FA')
    .slice(0, 2)
    .toUpperCase();
}

export function fishAvatarClass(seed: string): string {
  let hash = 0;
  const text = String(seed || 'fish');
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  }
  return `fish-avatar-${Math.abs(hash) % 8}`;
}

export function isFishVoiceFavorited(
  favorites: readonly FishFavoriteVoice[] | undefined,
  referenceId: string
): boolean {
  const ref = String(referenceId || '').trim();
  if (!ref || !Array.isArray(favorites)) return false;
  return favorites.some((item) => String(item.referenceId || '').trim() === ref);
}

export function toggleFishFavorite(
  favorites: readonly FishFavoriteVoice[] | undefined,
  voice: FishFavoriteVoice
): { favorites: FishFavoriteVoice[]; added: boolean } {
  const ref = String(voice.referenceId || '').trim();
  const current = Array.isArray(favorites) ? favorites : [];
  if (!ref) {
    return { favorites: [...current], added: false };
  }
  const exists = current.some((item) => String(item.referenceId || '').trim() === ref);
  if (exists) {
    return {
      favorites: current.filter((item) => String(item.referenceId || '').trim() !== ref),
      added: false
    };
  }
  const entry: FishFavoriteVoice = {
    referenceId: ref,
    name: String(voice.name || 'Voz personalizada').trim().slice(0, 120) || 'Voz personalizada',
    ...(voice.category ? { category: String(voice.category).trim().slice(0, 40) } : {}),
    ...(Array.isArray(voice.languages) && voice.languages.length > 0
      ? { languages: voice.languages.slice(0, 6).map((l) => String(l).trim().toLowerCase()) }
      : {}),
    ...(voice.description ? { description: String(voice.description).trim().slice(0, 240) } : {}),
    ...(voice.sampleAudioUrl ? { sampleAudioUrl: String(voice.sampleAudioUrl).trim() } : {})
  };
  const deduped = current.filter((item) => String(item.referenceId || '').trim() !== ref);
  return {
    favorites: [entry, ...deduped].slice(0, MAX_FISH_FAVORITES),
    added: true
  };
}

export function favoritesToFishVoices(
  favorites: readonly FishFavoriteVoice[] | undefined,
  query = '',
  language = ''
): FishVoice[] {
  if (!Array.isArray(favorites) || favorites.length === 0) return [];
  const q = normalizeGiftText(query);
  const lang = String(language || '').trim().toLowerCase();

  return favorites
    .filter((fav) => Boolean(fav?.referenceId))
    .map((fav): FishVoice => ({
      id: `fav:${fav.referenceId}`,
      referenceId: fav.referenceId,
      name: fav.name || 'Voz favorita',
      category: fav.category || 'favorites',
      languages: Array.isArray(fav.languages) ? fav.languages : [],
      tags: [],
      description: fav.description || '',
      recommended: false,
      sampleAudioUrl: fav.sampleAudioUrl || '',
      source: 'favorite'
    }))
    .filter((voice) => {
      if (lang && voice.languages.length > 0 && !voice.languages.includes(lang)) {
        return false;
      }
      if (!q) return true;
      return (
        normalizeGiftText(voice.name).includes(q) ||
        normalizeGiftText(voice.description).includes(q) ||
        normalizeGiftText(voice.referenceId).includes(q)
      );
    });
}

export function resolveThemePreference(
  preference: ThemePreference | string | undefined,
  date: Date = new Date()
): ResolvedTheme {
  if (preference === 'light' || preference === 'dark') return preference;
  return isNightTime(date) ? 'dark' : 'light';
}

export function getEncryptionAvailable(state: AppState | null): boolean {
  if (!state) return true;
  return state.encryptionAvailable !== false;
}

export interface ConnectionUiState {
  kind: 'connected' | 'connecting' | 'error' | 'disconnected';
  label: string;
  isConnected: boolean;
  isConnecting: boolean;
  isReconnecting: boolean;
  isError: boolean;
  canDisconnect: boolean;
  disableConnect: boolean;
  message: string;
}

export function deriveConnectionUiState(
  status?: TikTokStatus | null,
  locale: AppLocale = 'es'
): ConnectionUiState {
  const rawState = status?.state || 'disconnected';
  const rawMessage = status?.message || '';
  const isConnected = rawState === 'connected';
  const isReconnecting =
    !isConnected &&
    (rawState === 'reconnecting' ||
      Boolean(status?.reconnecting) ||
      /reintentando en|retrying in|tentando novamente em/i.test(rawMessage));
  const isConnecting = rawState === 'connecting' || isReconnecting;
  const isError = rawState === 'error' && !isReconnecting;

  let kind: ConnectionUiState['kind'] = 'disconnected';
  let label = t(locale, 'conn.disconnected');
  if (isConnected) {
    kind = 'connected';
    label = t(locale, 'conn.connected');
  } else if (isConnecting) {
    kind = 'connecting';
    label = isReconnecting ? t(locale, 'conn.reconnecting') : t(locale, 'conn.connecting');
  } else if (isError) {
    kind = 'error';
    label = t(locale, 'conn.error');
  }

  return {
    kind,
    label,
    isConnected,
    isConnecting,
    isReconnecting,
    isError,
    canDisconnect: isConnected || isConnecting || isError,
    disableConnect: isConnected || isConnecting,
    message: isError || isReconnecting ? rawMessage : ''
  };
}
