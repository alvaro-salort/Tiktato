import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultDiscord, normalizeDiscord } from './discord';
import {
  normalizeLanguagePreference,
  resolveLanguagePreference,
  toBcp47Locale,
  type AppLocale,
  type LanguagePreference
} from '../shared/i18n';
import type {
  AlertRule,
  AppConfig,
  EventType,
  FishFavoriteVoice,
  JarConfig,
  JarDonor,
  JarGiftFilterType,
  JarRanksOption,
  JarRecentGift,
  JarState,
  PublicConfig,
  PublicJar,
  SoundFile,
  StreamEvent,
  ThemePreference,
  TtsConfig,
  TtsVoiceProvider
} from '../shared/types';
import {
  AUDIO_EXTENSIONS,
  AUDIO_MIME_TYPES,
  BUILTIN_IDS,
  EVENT_TYPES,
  MAX_SOUND_BYTES,
  clampNumber,
  computeBaseRadius,
  computeGiftRadius
} from '../shared/utils';

export {
  AUDIO_EXTENSIONS,
  AUDIO_MIME_TYPES,
  BUILTIN_IDS,
  EVENT_TYPES,
  MAX_SOUND_BYTES,
  computeBaseRadius,
  computeGiftRadius
};

export const CONFIG_VERSION = 2;
export const MAX_FISH_FAVORITE_VOICES = 100;

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

function defaultRules(): AlertRule[] {
  return [
    {
      id: 'rule_gift_default',
      eventType: 'gift',
      giftName: '',
      minCoins: 1,
      soundId: 'builtin:coin',
      volume: 1,
      cooldownSeconds: 5,
      enabled: true,
      order: 0
    },
    {
      id: 'rule_follow_default',
      eventType: 'follow',
      giftName: '',
      minCoins: 0,
      soundId: 'builtin:chime',
      volume: 0.85,
      cooldownSeconds: 0,
      enabled: true,
      order: 1
    },
    {
      id: 'rule_share_default',
      eventType: 'share',
      giftName: '',
      minCoins: 0,
      soundId: 'builtin:pop',
      volume: 0.8,
      cooldownSeconds: 0,
      enabled: true,
      order: 2
    }
  ];
}

export function createDefaultJarConfig(): JarConfig {
  return {
    goalCoins: 1000,
    accent: '#e83e5f',
    giftType: 'allGifts',
    minimumValue: 1,
    selectedGifts: [],
    xOffset: 0,
    yOffset: 0,
    scale: 1.0,
    giftScale: 1.0,
    numberOfRanks: 'top5',
    displayRankBadges: true,
    displayLeaderboard: true,
    showTotalCoins: true,
    displayAlert: true,
    leaderboardDuration: 5,
    alertDuration: 5,
    autoOpenStudio: false
  };
}

export function createDefaultJarState(): JarState {
  return {
    currentCoins: 0,
    currentGifts: 0,
    topDonors: [],
    recentGifts: []
  };
}

export function createDefaultTtsConfig(): TtsConfig {
  return {
    enabled: true,
    chatEnabled: true,
    readUsername: true,
    giftsEnabled: false,
    minCoins: 1,
    volume: 0.8,
    voiceProvider: 'local',
    voiceLanguage: 'es-ES',
    voiceId: 'local',
    fishVoiceName: '',
    fishModel: 's2.1-pro-free',
    fishFavoriteVoices: [],
    ducking: true,
    duckingLevel: 0.25,
    antiSpam: true,
    playEveryStreak: false,
    maxChars: 120,
    filterChatByRole: false,
    allowModerators: true,
    allowSubscribers: true,
    allowHighlighted: true,
    allowFriends: false,
    allowFollowers: false,
    allowGifter: false,
    minGifterLevel: 1,
    allowMember: false,
    minMemberLevel: 1
  };
}

export function createDefaultConfig({
  systemLocale
}: { systemLocale?: string } = {}): AppConfig {
  const defaultTts = createDefaultTtsConfig();
  if (systemLocale) {
    defaultTts.voiceLanguage = toBcp47Locale(resolveLanguagePreference('auto', systemLocale));
  }
  return {
    version: CONFIG_VERSION,
    username: '',
    autoConnect: false,
    masterVolume: 0.8,
    playInDashboard: false,
    theme: 'auto',
    language: 'auto',
    sessionIdEncrypted: '',
    ttTargetIdcEncrypted: '',
    fishApiKeyEncrypted: '',
    overlay: {
      port: 3477,
      token: crypto.randomBytes(24).toString('hex'),
      position: 'bottom',
      accent: '#ff3d81',
      showGiftImage: true,
      durationMs: 5000
    },
    jar: createDefaultJarConfig(),
    tts: defaultTts,
    rules: defaultRules(),
    sounds: [],
    soundsPlayEveryStreak: true,
    discord: createDefaultDiscord(),
    lastSeenVersion: ''
  };
}

export function normalizeRule(input: unknown, index = 0): AlertRule | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const eventType: EventType = EVENT_TYPES.includes(raw.eventType as EventType)
    ? (raw.eventType as EventType)
    : 'gift';
  const giftName = eventType === 'gift' ? String(raw.giftName || '').trim().slice(0, 80) : '';
  const giftId = eventType === 'gift' ? String(raw.giftId || '').trim().slice(0, 40) : '';
  const giftImageUrl =
    eventType === 'gift' ? String(raw.giftImageUrl || '').trim().slice(0, 500) : '';
  const soundId = String(raw.soundId || 'builtin:coin');
  const rawId = String(raw.id || '');
  const rule: AlertRule = {
    id: /^rule_[a-z0-9_]+$/i.test(rawId) ? rawId : makeId('rule'),
    eventType,
    giftName,
    minCoins:
      eventType === 'gift' ? Math.round(clampNumber(raw.minCoins, 0, 0, 1_000_000)) : 0,
    soundId,
    volume: clampNumber(raw.volume, 1, 0, 1.5),
    cooldownSeconds: Math.round(clampNumber(raw.cooldownSeconds, 0, 0, 86_400)),
    enabled: raw.enabled !== false,
    order:
      raw.order !== null && raw.order !== undefined && raw.order !== '' && Number.isFinite(Number(raw.order))
        ? Number(raw.order)
        : index
  };
  if (giftId) rule.giftId = giftId;
  if (giftImageUrl) rule.giftImageUrl = giftImageUrl;
  return rule;
}

export function normalizeSound(input: unknown): SoundFile | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const id = String(raw.id || '');
  const filename = path.basename(String(raw.filename || ''));
  if (!/^sound_[a-z0-9]+$/i.test(id) || !filename) return null;
  return {
    id,
    name: String(raw.name || filename).trim().slice(0, 80) || filename,
    filename,
    mime: String(raw.mime || 'application/octet-stream').slice(0, 100),
    size: Math.max(0, Number(raw.size) || 0),
    createdAt: String(raw.createdAt || new Date().toISOString())
  };
}

export function normalizeJarConfig(input: unknown): JarConfig {
  const defaults = createDefaultJarConfig();
  const jar = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};

  const selectedGifts = Array.isArray(jar.selectedGifts)
    ? jar.selectedGifts
        .map((id) => String(id || '').trim())
        .filter(Boolean)
        .slice(0, 100)
    : [];

  const giftType: JarGiftFilterType =
    jar.giftType === 'allGifts' ||
    jar.giftType === 'minimumValue' ||
    jar.giftType === 'selectedGifts'
      ? jar.giftType
      : defaults.giftType;

  const numberOfRanks: JarRanksOption =
    jar.numberOfRanks === 'top3' ||
    jar.numberOfRanks === 'top5' ||
    jar.numberOfRanks === 'top10'
      ? jar.numberOfRanks
      : defaults.numberOfRanks;

  return {
    goalCoins: Math.round(clampNumber(jar.goalCoins, defaults.goalCoins, 1, 1_000_000_000)),
    accent: /^#[0-9a-f]{6}$/i.test(String(jar.accent || ''))
      ? String(jar.accent)
      : defaults.accent,
    giftType,
    minimumValue: Math.round(clampNumber(jar.minimumValue, defaults.minimumValue, 1, 1_000_000)),
    selectedGifts,
    xOffset: clampNumber(jar.xOffset, 0, -2000, 2000),
    yOffset: clampNumber(jar.yOffset, 0, -2000, 2000),
    scale: Number(clampNumber(jar.scale, 1.0, 0.1, 3.0).toFixed(2)),
    giftScale: Number(clampNumber(jar.giftScale, 1.0, 0.1, 3.0).toFixed(2)),
    numberOfRanks,
    displayRankBadges: jar.displayRankBadges !== false,
    displayLeaderboard: jar.displayLeaderboard !== false,
    showTotalCoins: jar.showTotalCoins !== false,
    displayAlert: jar.displayAlert !== false,
    leaderboardDuration: Math.round(
      clampNumber(jar.leaderboardDuration, defaults.leaderboardDuration, 1, 60)
    ),
    alertDuration: Math.round(clampNumber(jar.alertDuration, defaults.alertDuration, 1, 60)),
    autoOpenStudio: jar.autoOpenStudio === true
  };
}

export function normalizeJarState(input: unknown): JarState {
  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};

  const recentGifts: JarRecentGift[] = Array.isArray(raw.recentGifts)
    ? raw.recentGifts
        .filter((gift): gift is Record<string, unknown> => Boolean(gift && typeof gift === 'object'))
        .slice(0, 8)
        .map((gift) => ({
          name: String(gift.name || 'Regalo').slice(0, 60),
          imageUrl: String(gift.imageUrl || '').slice(0, 500),
          coins: Math.max(0, Number(gift.coins) || 0),
          username: String(gift.username || '').slice(0, 80),
          at: String(gift.at || new Date().toISOString())
        }))
    : [];

  const topDonors: JarDonor[] = Array.isArray(raw.topDonors)
    ? raw.topDonors
        .filter((donor): donor is Record<string, unknown> => Boolean(donor && typeof donor === 'object'))
        .slice(0, 20)
        .map((donor) => ({
          username: String(donor.username || '').slice(0, 80),
          displayName: String(donor.displayName || donor.username || 'Alguien').slice(0, 80),
          avatarUrl: String(donor.avatarUrl || '').slice(0, 500),
          totalCoins: Math.max(0, Number(donor.totalCoins) || 0)
        }))
    : [];

  return {
    currentCoins: Math.round(clampNumber(raw.currentCoins, 0, 0, 1_000_000_000)),
    currentGifts: Math.round(clampNumber(raw.currentGifts, 0, 0, 1_000_000_000)),
    topDonors,
    recentGifts
  };
}

export function normalizeFishFavoriteVoices(input: unknown): FishFavoriteVoice[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const result: FishFavoriteVoice[] = [];

  for (const entry of input) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    const rawRef = String(raw.referenceId || '').trim();
    const cleanedRef = rawRef.startsWith('fish:') ? rawRef.slice(5).trim() : rawRef;
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cleanedRef)) continue;
    if (seen.has(cleanedRef)) continue;
    seen.add(cleanedRef);

    const fav: FishFavoriteVoice = {
      referenceId: cleanedRef,
      name: String(raw.name || cleanedRef).trim().slice(0, 100) || cleanedRef
    };

    const category = String(raw.category || '').trim().slice(0, 40);
    if (category) fav.category = category;

    if (Array.isArray(raw.languages)) {
      const languages = raw.languages
        .map((lang) => String(lang || '').trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 10);
      if (languages.length > 0) fav.languages = languages;
    }

    const description = String(raw.description || '').trim().slice(0, 180);
    if (description) fav.description = description;

    const sampleAudioUrl = String(raw.sampleAudioUrl || '').trim().slice(0, 500);
    if (sampleAudioUrl) fav.sampleAudioUrl = sampleAudioUrl;

    result.push(fav);
    if (result.length >= MAX_FISH_FAVORITE_VOICES) break;
  }

  return result;
}

export function normalizeTts(input: unknown): TtsConfig {
  const defaults = createDefaultTtsConfig();
  const tts = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const voiceProvider: TtsVoiceProvider =
    tts.voiceProvider === 'local' || tts.voiceProvider === 'fish'
      ? tts.voiceProvider
      : defaults.voiceProvider;

  const rawVoiceId = String(tts.voiceId || '').trim();
  const voiceId =
    rawVoiceId && !rawVoiceId.startsWith('google:')
      ? rawVoiceId.slice(0, 120)
      : defaults.voiceId;

  return {
    enabled: tts.enabled !== false,
    chatEnabled: tts.chatEnabled !== false,
    readUsername: tts.readUsername !== false,
    giftsEnabled: tts.giftsEnabled === true,
    minCoins: Math.round(clampNumber(tts.minCoins, defaults.minCoins, 0, 1_000_000)),
    volume: clampNumber(tts.volume, defaults.volume, 0, 1),
    voiceProvider,
    voiceLanguage: String(tts.voiceLanguage || defaults.voiceLanguage).slice(0, 20),
    voiceId,
    fishVoiceName: String(tts.fishVoiceName || '').trim().slice(0, 100),
    fishModel:
      String(tts.fishModel || defaults.fishModel).trim().slice(0, 60) || defaults.fishModel,
    fishFavoriteVoices: normalizeFishFavoriteVoices(tts.fishFavoriteVoices),
    ducking: tts.ducking !== false,
    duckingLevel: clampNumber(tts.duckingLevel, defaults.duckingLevel, 0, 1),
    antiSpam: tts.antiSpam !== undefined ? Boolean(tts.antiSpam) : true,
    playEveryStreak: tts.playEveryStreak === true,
    maxChars: Math.round(clampNumber(tts.maxChars, defaults.maxChars, 20, 500)),
    filterChatByRole: tts.filterChatByRole === true,
    allowModerators: tts.allowModerators !== false,
    allowSubscribers: tts.allowSubscribers !== false,
    allowHighlighted: tts.allowHighlighted !== false,
    allowFriends: tts.allowFriends === true,
    allowFollowers: tts.allowFollowers === true,
    allowGifter: tts.allowGifter === true,
    minGifterLevel: Math.round(clampNumber(tts.minGifterLevel, defaults.minGifterLevel, 1, 100)),
    allowMember: tts.allowMember === true,
    minMemberLevel: Math.round(clampNumber(tts.minMemberLevel, defaults.minMemberLevel, 1, 100))
  };
}

export function normalizeConfig(input: unknown): AppConfig {
  const defaults = createDefaultConfig();
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const overlay =
    source.overlay && typeof source.overlay === 'object'
      ? (source.overlay as Record<string, unknown>)
      : {};

  const rules = Array.isArray(source.rules)
    ? source.rules
        .map((rule, idx) => normalizeRule(rule, idx))
        .filter((rule): rule is AlertRule => rule !== null)
    : defaults.rules;

  const soundsObj =
    source.sounds && !Array.isArray(source.sounds) && typeof source.sounds === 'object'
      ? (source.sounds as Record<string, unknown>)
      : null;

  const soundsPlayEveryStreak =
    source.soundsPlayEveryStreak !== undefined
      ? Boolean(source.soundsPlayEveryStreak)
      : soundsObj?.playEveryStreak !== undefined
        ? Boolean(soundsObj.playEveryStreak)
        : true;

  const sounds = Array.isArray(source.sounds)
    ? source.sounds
        .map((sound) => normalizeSound(sound))
        .filter((sound): sound is SoundFile => sound !== null)
    : [];

  const theme: ThemePreference =
    source.theme === 'light' || source.theme === 'dark' || source.theme === 'auto'
      ? source.theme
      : defaults.theme;
  const language: LanguagePreference = normalizeLanguagePreference(source.language);

  return {
    version: CONFIG_VERSION,
    username: String(source.username || '').trim().replace(/^@+/, '').trim().slice(0, 80),
    autoConnect: source.autoConnect === true,
    masterVolume: clampNumber(source.masterVolume, defaults.masterVolume, 0, 1),
    playInDashboard: source.playInDashboard === true,
    theme,
    language,
    sessionIdEncrypted: String(source.sessionIdEncrypted || ''),
    ttTargetIdcEncrypted: String(source.ttTargetIdcEncrypted || ''),
    fishApiKeyEncrypted: String(source.fishApiKeyEncrypted || ''),
    overlay: {
      port: Math.round(clampNumber(overlay.port, defaults.overlay.port, 1024, 65535)),
      token: /^[a-f0-9]{16,128}$/i.test(String(overlay.token || ''))
        ? String(overlay.token)
        : defaults.overlay.token,
      position: overlay.position === 'top' ? 'top' : 'bottom',
      accent: /^#[0-9a-f]{6}$/i.test(String(overlay.accent || ''))
        ? String(overlay.accent)
        : defaults.overlay.accent,
      showGiftImage: overlay.showGiftImage !== false,
      durationMs: Math.round(
        clampNumber(overlay.durationMs, defaults.overlay.durationMs, 1500, 20_000)
      )
    },
    jar: normalizeJarConfig(source.jar),
    tts: normalizeTts(source.tts),
    rules,
    sounds,
    soundsPlayEveryStreak,
    discord: normalizeDiscord(source.discord),
    lastSeenVersion: String(source.lastSeenVersion || '').trim().slice(0, 32)
  };
}

export function configPath(userDataDir: string): string {
  return path.join(userDataDir, 'config.json');
}

export function jarStatePath(userDataDir: string): string {
  return path.join(userDataDir, 'jar-state.json');
}

export function soundsDir(userDataDir: string): string {
  return path.join(userDataDir, 'sounds');
}

function ensureDirectories(userDataDir: string): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(soundsDir(userDataDir), { recursive: true });
}

function isRetryableFsError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === 'EPERM' || code === 'EBUSY';
}

function writeJsonAtomicSync(file: string, data: unknown): void {
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2), 'utf8');
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        fs.renameSync(temporary, file);
        return;
      } catch (error) {
        if (!isRetryableFsError(error) || attempt === 2) throw error;
      }
    }
  } catch (error) {
    try {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    } catch {
      // Ignorado.
    }
    throw error;
  }
}

export function loadConfig(userDataDir: string): AppConfig {
  ensureDirectories(userDataDir);
  const file = configPath(userDataDir);
  if (!fs.existsSync(file)) {
    const config = createDefaultConfig();
    saveConfig(userDataDir, config);
    return config;
  }
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return normalizeConfig(parsed);
  } catch {
    const backup = `${file}.corrupt-${Date.now()}`;
    try {
      fs.copyFileSync(file, backup);
    } catch {
      // Si no se puede respaldar, se continúa con la configuración por defecto.
    }
    const config = createDefaultConfig();
    saveConfig(userDataDir, config);
    return config;
  }
}

export function saveConfig(userDataDir: string, config: unknown): AppConfig {
  ensureDirectories(userDataDir);
  const normalized = normalizeConfig(config);
  writeJsonAtomicSync(configPath(userDataDir), normalized);
  return normalized;
}

// --- Volatile jar live state (jar-state.json) ---

interface PendingJarSave {
  userDataDir: string;
  state: JarState;
  firstQueuedAt: number;
  timer: ReturnType<typeof setTimeout>;
}

interface InFlightJarSave {
  userDataDir: string;
  state: JarState;
  gen: number;
}

const pendingJarSaves = new Map<string, PendingJarSave>();
const inFlightJarSaves = new Map<string, InFlightJarSave>();
const jarSaveGenerations = new Map<string, number>();
const jarWriteQueues = new Map<string, Promise<unknown>>();

function bumpJarGeneration(dirKey: string): number {
  const next = (jarSaveGenerations.get(dirKey) || 0) + 1;
  jarSaveGenerations.set(dirKey, next);
  return next;
}

function enqueueJarWrite<T>(dirKey: string, task: () => Promise<T>): Promise<T> {
  const previous = jarWriteQueues.get(dirKey) || Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  jarWriteQueues.set(dirKey, next);
  void next.finally(() => {
    if (jarWriteQueues.get(dirKey) === next) {
      jarWriteQueues.delete(dirKey);
    }
  });
  return next;
}

function hasLegacyJarStateFields(obj: unknown): obj is Record<string, unknown> {
  if (!obj || typeof obj !== 'object') return false;
  const raw = obj as Record<string, unknown>;
  return (
    raw.currentCoins !== undefined ||
    raw.currentGifts !== undefined ||
    Array.isArray(raw.topDonors) ||
    Array.isArray(raw.recentGifts)
  );
}

function readLegacyJarFromConfig(userDataDir: string): Record<string, unknown> | null {
  const cfgFile = configPath(userDataDir);
  if (!fs.existsSync(cfgFile)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) as { jar?: unknown };
    if (hasLegacyJarStateFields(parsed?.jar)) {
      return parsed.jar;
    }
  } catch {
    // Ignorado si config.json está vacío o corrupto.
  }
  return null;
}

export function loadJarState(userDataDir: string, legacyRawJar?: unknown): JarState {
  ensureDirectories(userDataDir);
  const file = jarStatePath(userDataDir);
  if (!fs.existsSync(file)) {
    const legacySource = hasLegacyJarStateFields(legacyRawJar)
      ? legacyRawJar
      : readLegacyJarFromConfig(userDataDir);
    const initial = legacySource ? normalizeJarState(legacySource) : createDefaultJarState();
    saveJarState(userDataDir, initial);
    return initial;
  }
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return normalizeJarState(parsed);
  } catch {
    const backup = `${file}.corrupt-${Date.now()}`;
    try {
      fs.copyFileSync(file, backup);
    } catch {
      // Ignorado.
    }
    const fresh = createDefaultJarState();
    saveJarState(userDataDir, fresh);
    return fresh;
  }
}

export function saveJarState(userDataDir: string, state: unknown): JarState {
  const dirKey = path.resolve(userDataDir);
  const pending = pendingJarSaves.get(dirKey);
  if (pending) {
    clearTimeout(pending.timer);
    pendingJarSaves.delete(dirKey);
  }
  inFlightJarSaves.delete(dirKey);
  bumpJarGeneration(dirKey);
  ensureDirectories(userDataDir);
  const normalized = normalizeJarState(state);
  writeJsonAtomicSync(jarStatePath(userDataDir), normalized);
  return normalized;
}

async function writeJarStateAsync(
  userDataDir: string,
  normalized: JarState,
  expectedGen: number
): Promise<JarState> {
  const dirKey = path.resolve(userDataDir);
  return enqueueJarWrite(dirKey, async () => {
    await fs.promises.mkdir(userDataDir, { recursive: true });
    if (jarSaveGenerations.get(dirKey) !== expectedGen) return normalized;

    const file = jarStatePath(userDataDir);
    const temporary = `${file}.${process.pid}.${expectedGen}.tmp`;
    try {
      await fs.promises.writeFile(temporary, JSON.stringify(normalized, null, 2), 'utf8');
      if (jarSaveGenerations.get(dirKey) !== expectedGen) {
        await fs.promises.unlink(temporary).catch(() => {});
        return normalized;
      }
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          if (jarSaveGenerations.get(dirKey) !== expectedGen) {
            await fs.promises.unlink(temporary).catch(() => {});
            return normalized;
          }
          await fs.promises.rename(temporary, file);
          break;
        } catch (error) {
          if (!isRetryableFsError(error) || attempt === 2) throw error;
          await new Promise((resolve) => setTimeout(resolve, 30 * (attempt + 1)));
        }
      }
    } catch (error) {
      await fs.promises.unlink(temporary).catch(() => {});
      throw error;
    }
    return normalized;
  });
}

export function scheduleSaveJarState(
  userDataDir: string,
  state: unknown,
  { delayMs = 1000, maxWaitMs = 5000 }: { delayMs?: number; maxWaitMs?: number } = {}
): JarState {
  const dirKey = path.resolve(userDataDir);
  const normalized = normalizeJarState(state);
  const now = Date.now();
  const existing = pendingJarSaves.get(dirKey);
  const firstQueuedAt = existing ? existing.firstQueuedAt : now;

  if (existing) {
    clearTimeout(existing.timer);
  }

  const elapsed = now - firstQueuedAt;
  const effectiveDelay = Math.max(
    0,
    Math.min(Number(delayMs) || 1000, Math.max(0, (Number(maxWaitMs) || 5000) - elapsed))
  );

  const timer = setTimeout(() => {
    const current = pendingJarSaves.get(dirKey);
    if (!current) return;
    pendingJarSaves.delete(dirKey);
    const gen = bumpJarGeneration(dirKey);
    inFlightJarSaves.set(dirKey, {
      userDataDir: current.userDataDir,
      state: current.state,
      gen
    });
    writeJarStateAsync(current.userDataDir, current.state, gen)
      .catch(() => {
        try {
          if (jarSaveGenerations.get(dirKey) === gen) {
            saveJarState(current.userDataDir, current.state);
          }
        } catch {
          // Ignorado si el directorio temporal ya fue eliminado.
        }
      })
      .finally(() => {
        if (inFlightJarSaves.get(dirKey)?.gen === gen) {
          inFlightJarSaves.delete(dirKey);
        }
      });
  }, effectiveDelay);
  timer.unref?.();

  pendingJarSaves.set(dirKey, {
    userDataDir,
    state: normalized,
    firstQueuedAt,
    timer
  });

  return normalized;
}

export function flushJarStateSave(userDataDir?: string): JarState | null {
  if (userDataDir) {
    const dirKey = path.resolve(userDataDir);
    const pending = pendingJarSaves.get(dirKey);
    const inFlight = inFlightJarSaves.get(dirKey);
    if (!pending && !inFlight) return null;
    if (pending) {
      clearTimeout(pending.timer);
      pendingJarSaves.delete(dirKey);
    }
    inFlightJarSaves.delete(dirKey);
    const target = pending || inFlight;
    return target ? saveJarState(target.userDataDir, target.state) : null;
  }

  let lastSaved: JarState | null = null;
  const allKeys = new Set([...pendingJarSaves.keys(), ...inFlightJarSaves.keys()]);
  for (const dirKey of allKeys) {
    const pending = pendingJarSaves.get(dirKey);
    const inFlight = inFlightJarSaves.get(dirKey);
    if (pending) {
      clearTimeout(pending.timer);
      pendingJarSaves.delete(dirKey);
    }
    inFlightJarSaves.delete(dirKey);
    const target = pending || inFlight;
    if (!target) continue;
    try {
      lastSaved = saveJarState(target.userDataDir, target.state);
    } catch {
      // Ignorado al cerrar si no se puede escribir.
    }
  }
  return lastSaved;
}

export function hasPendingJarStateSave(userDataDir?: string): boolean {
  if (userDataDir) {
    const dirKey = path.resolve(userDataDir);
    return pendingJarSaves.has(dirKey) || inFlightJarSaves.has(dirKey);
  }
  return pendingJarSaves.size > 0 || inFlightJarSaves.size > 0;
}

// --- Jar domain helpers ---

export function shouldPassJarFilter(
  jarConfig: Partial<JarConfig> | null | undefined,
  event: Partial<StreamEvent> | null | undefined
): boolean {
  if (!event || event.type !== 'gift') return false;
  const giftType = jarConfig?.giftType || 'allGifts';
  const totalCoins = Number(event.coins || 0);
  const repeatCount = Number(event.repeatCount || 0);
  const coinsPerGift = Number(
    event.coinsPerGift || (repeatCount ? Math.round(totalCoins / repeatCount) : totalCoins) || 0
  );

  if (giftType === 'minimumValue') {
    const min = Math.max(1, Number(jarConfig?.minimumValue) || 1);
    if (coinsPerGift < min && totalCoins < min) {
      return false;
    }
  }

  if (giftType === 'selectedGifts') {
    const selected = Array.isArray(jarConfig?.selectedGifts) ? jarConfig.selectedGifts : [];
    if (selected.length > 0) {
      const idMatch = Boolean(event.giftId && selected.includes(String(event.giftId)));
      const nameMatch = Boolean(
        event.giftName &&
          selected.some((item) => item.toLowerCase() === event.giftName!.toLowerCase())
      );
      if (!idMatch && !nameMatch) {
        return false;
      }
    }
  }

  return true;
}

export function updateTopDonorsList(
  currentDonors: readonly JarDonor[] = [],
  {
    username,
    displayName,
    avatarUrl,
    coins = 0
  }: { username?: string; displayName?: string; avatarUrl?: string; coins?: number } = {}
): JarDonor[] {
  if (!username || coins <= 0) return Array.isArray(currentDonors) ? [...currentDonors] : [];
  const list = (Array.isArray(currentDonors) ? currentDonors : []).map((donor) => ({ ...donor }));
  const existing = list.find((donor) => donor.username.toLowerCase() === username.toLowerCase());
  if (existing) {
    existing.totalCoins += coins;
    if (displayName) existing.displayName = displayName;
    if (avatarUrl) existing.avatarUrl = avatarUrl;
  } else {
    list.push({
      username,
      displayName: displayName || username,
      avatarUrl: avatarUrl || '',
      totalCoins: coins
    });
  }
  list.sort((a, b) => b.totalCoins - a.totalCoins);
  if (list.length > 20) list.length = 20;
  return list;
}

export function buildPublicJar(
  jarConfig?: Partial<JarConfig> | null,
  jarState?: Partial<JarState> | null
): PublicJar {
  const cfg = normalizeJarConfig(jarConfig);
  const state = normalizeJarState(jarState);
  const percent = Math.max(
    0,
    Math.min(100, (state.currentCoins / Math.max(1, cfg.goalCoins)) * 100)
  );
  return {
    ...cfg,
    ...state,
    percent,
    completed: percent >= 100
  };
}

export function buildPublicConfig(
  config: AppConfig,
  jarState: JarState = createDefaultJarState(),
  {
    overlayUrl = '',
    encryptionAvailable = false,
    resolvedLanguage
  }: { overlayUrl?: string; encryptionAvailable?: boolean; resolvedLanguage?: AppLocale } = {}
): PublicConfig {
  const language = normalizeLanguagePreference(config.language);
  return {
    version: config.version,
    username: config.username,
    autoConnect: config.autoConnect,
    masterVolume: config.masterVolume,
    playInDashboard: config.playInDashboard,
    theme: config.theme,
    language,
    resolvedLanguage: resolvedLanguage || resolveLanguagePreference(language),
    hasSession: Boolean(config.sessionIdEncrypted),
    hasFishApiKey: Boolean(config.fishApiKeyEncrypted),
    encryptionAvailable: Boolean(encryptionAvailable),
    overlay: {
      port: config.overlay.port,
      position: config.overlay.position,
      accent: config.overlay.accent,
      showGiftImage: config.overlay.showGiftImage,
      durationMs: config.overlay.durationMs
    },
    overlayUrl,
    jar: buildPublicJar(config.jar, jarState),
    tts: normalizeTts(config.tts),
    rules: config.rules,
    sounds: [...(config.sounds || [])],
    soundsPlayEveryStreak: config.soundsPlayEveryStreak !== false
  };
}

// --- Sound file management ---

export async function importSoundAsync(
  userDataDir: string,
  sourcePath: string,
  displayName?: string
): Promise<SoundFile> {
  const stats = await fs.promises.stat(sourcePath);
  if (!stats.isFile()) throw new Error('El archivo seleccionado no es válido.');
  if (stats.size > MAX_SOUND_BYTES) throw new Error('El sonido supera el límite de 30 MB.');
  const extension = path.extname(sourcePath).toLowerCase();
  if (!AUDIO_EXTENSIONS.has(extension)) {
    throw new Error('Formato no compatible. Usa MP3, WAV, OGG, M4A, AAC, FLAC o WEBM.');
  }
  await fs.promises.mkdir(userDataDir, { recursive: true });
  await fs.promises.mkdir(soundsDir(userDataDir), { recursive: true });
  const id = makeId('sound');
  const filename = `${id}${extension}`;
  await fs.promises.copyFile(sourcePath, path.join(soundsDir(userDataDir), filename));
  return {
    id,
    name:
      String(displayName || path.basename(sourcePath, extension))
        .trim()
        .slice(0, 80) || 'Sonido',
    filename,
    mime: AUDIO_MIME_TYPES[extension] || 'application/octet-stream',
    size: stats.size,
    createdAt: new Date().toISOString()
  };
}

export function deleteSoundFile(
  userDataDir: string,
  sound: Pick<SoundFile, 'filename'> | null | undefined
): void {
  if (!sound || !sound.filename) return;
  const file = path.join(soundsDir(userDataDir), path.basename(sound.filename));
  if (fs.existsSync(file)) fs.unlinkSync(file);
}
