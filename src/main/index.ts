import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  powerSaveBlocker,
  safeStorage,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent
} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  IPC_CHANNELS,
  type ConnectPayload,
  type DiscordActionResult,
  type DiscordOptionsPatch,
  type LoginTikTokResult,
  type SettingsPatch,
  type TestEventInput,
  type TtsDuckingPayload
} from '../shared/ipc';
import type {
  ActivityItem,
  AlertPayload,
  AlertRule,
  AppConfig,
  AppState,
  DiscordStatus,
  FishListVoicesQuery,
  FishSynthesizeRequest,
  JarGiftPayload,
  JarState,
  NormalizedEvent,
  PlayableSound,
  ReleaseNotes,
  SoundFile,
  StateVersions,
  StreamEvent,
  StudioBg,
  ThemePreference
} from '../shared/types';
import {
  getBuiltinSoundMeta,
  normalizeLanguagePreference,
  resolveLanguagePreference,
  t,
  toBcp47Locale,
  type AppLocale
} from '../shared/i18n';
import { getReleaseNotes, resolveWhatsNew } from '../shared/changelog';
import { clampNumber, isNightTime } from '../shared/utils';
import {
  createEventPipeline,
  makeTestEvent,
  type EventPipelineResult,
  type StreakResult
} from './events';
import {
  DiscordError,
  connectDiscord,
  formatLiveMessage,
  getDiscordDefaultMessage,
  isBuiltinDiscordDefault,
  isValidWebhookUrl,
  liveUrl,
  redactWebhookUrl,
  sendWebhook,
  shouldNotify
} from './discord';
import { FishAudioService } from './fish-audio';
import {
  getActiveCatalog,
  loadGiftsCatalog,
  localizeCatalogForLanguage,
  refreshGiftsCatalog
} from './gifts-catalog';
import { createLogger, type AppLogger } from './logger';
import { OverlayServer } from './overlay-server';
import {
  buildPublicConfig,
  buildPublicJar,
  configPath,
  createDefaultConfig,
  createDefaultJarState,
  deleteSoundFile,
  flushJarStateSave,
  importSoundAsync,
  loadConfig,
  loadJarState,
  normalizeJarConfig,
  normalizeRule,
  normalizeTts,
  saveConfig,
  saveJarState,
  scheduleSaveJarState,
  shouldPassJarFilter,
  soundsDir,
  updateTopDonorsList
} from './store';
import { TikTokService } from './tiktok-service';
import { setupAutoUpdater, type UpdaterApi } from './updater';

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const isDev = process.argv.includes('--dev');
const allowDevHarness = isDev && !app.isPackaged;
const MAX_ACTIVITY = 40;
const MAX_UNIQUE_USERS = 10_000;
const STATE_COALESCE_MS = 80;
const TIKTOK_LOGIN_PARTITION = 'persist:tiktok-login';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VALID_STUDIO_BGS = new Set<StudioBg>(['green', 'dark', 'blue', 'magenta', 'transparent']);
const THEME_BACKGROUNDS = {
  light: '#fff8f5',
  dark: '#140f0b'
} as const;

// Paths anchored to dist-app/main/index.cjs -> dist-app/ and <appRoot>/
const distAppDir = path.resolve(__dirname, '..');
const appRootDir = path.resolve(__dirname, '..', '..');
const appIconPath = path.join(appRootDir, 'build', 'icon.png');
const preloadMainPath = path.join(distAppDir, 'preload', 'main.cjs');
const preloadStudioPath = path.join(distAppDir, 'preload', 'studio.cjs');
const rendererHtmlPath = path.join(distAppDir, 'renderer', 'index.html');
const overlayAssetsDir = path.join(distAppDir, 'overlay');
const sharedAssetsDir = path.join(distAppDir, 'shared');

if (process.env.TIKTATO_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.TIKTATO_USER_DATA));
} else if (process.env.PORTABLE_EXECUTABLE_DIR) {
  const portableDataDir = path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'tiktato-data');
  if (fs.existsSync(portableDataDir)) {
    app.setPath('userData', portableDataDir);
  }
}

let logger: AppLogger = createLogger();
let mainWindow: BrowserWindow | null = null;
let loginWindow: BrowserWindow | null = null;
let jarStudioWindow: BrowserWindow | null = null;
let overlayStudioWindow: BrowserWindow | null = null;
let lastJarStudioBg: StudioBg = 'green';
let lastOverlayStudioBg: StudioBg = 'green';

let config: AppConfig = createDefaultConfig();
let jarState: JarState = createDefaultJarState();
let pendingWhatsNew: ReleaseNotes | null = null;

function activeLocale(): AppLocale {
  let systemLocale = '';
  try {
    systemLocale = app.getLocale();
  } catch {
    systemLocale = '';
  }
  return resolveLanguagePreference(config.language, systemLocale);
}
let overlayServer: OverlayServer | null = null;
let tiktok: TikTokService | null = null;
let updaterApi: UpdaterApi | null = null;
let fishAudio: FishAudioService | null = null;
let quitting = false;
let whenReadyTimestamp = 0;
let powerSaveBlockerId: number | null = null;
let stateUpdateTimer: ReturnType<typeof setTimeout> | null = null;
let jarEventSeq = 0;

const stateVersions: StateVersions = { settings: 1, rules: 1, jar: 1, tts: 1 };
const recentActivity: ActivityItem[] = [];
const stats = {
  gifts: 0,
  coins: 0,
  follows: 0,
  shares: 0,
  likes: 0,
  uniqueUsers: new Set<string>()
};

const eventPipeline = createEventPipeline({
  resolveSound
});

// --- System resources ---

function acquireStreamResources(): void {
  try {
    if (powerSaveBlockerId === null || !powerSaveBlocker.isStarted(powerSaveBlockerId)) {
      powerSaveBlockerId = powerSaveBlocker.start('prevent-app-suspension');
      logger.info(`[sistema] powerSaveBlocker activado (id: ${powerSaveBlockerId})`);
    }
  } catch (error) {
    logger.warn('[sistema] no se pudo activar powerSaveBlocker', error);
  }
  try {
    if (os.constants?.priority?.PRIORITY_ABOVE_NORMAL !== undefined) {
      os.setPriority(os.constants.priority.PRIORITY_ABOVE_NORMAL);
      logger.info('[sistema] prioridad de proceso establecida en ABOVE_NORMAL');
    }
  } catch (error) {
    logger.warn('[sistema] no se pudo elevar la prioridad del proceso', error);
  }
}

function releaseStreamResources(): void {
  try {
    if (powerSaveBlockerId !== null && powerSaveBlocker.isStarted(powerSaveBlockerId)) {
      powerSaveBlocker.stop(powerSaveBlockerId);
      logger.info(`[sistema] powerSaveBlocker liberado (id: ${powerSaveBlockerId})`);
      powerSaveBlockerId = null;
    }
  } catch (error) {
    logger.warn('[sistema] no se pudo detener powerSaveBlocker', error);
  }
  try {
    if (os.constants?.priority?.PRIORITY_NORMAL !== undefined) {
      os.setPriority(os.constants.priority.PRIORITY_NORMAL);
      logger.info('[sistema] prioridad de proceso restaurada a NORMAL');
    }
  } catch (error) {
    logger.warn('[sistema] no se pudo restaurar la prioridad del proceso', error);
  }
}

// --- Secret encryption ---

function isEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function encryptSecret(value: string): string {
  const text = String(value || '');
  if (!text) return '';
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return `enc:${safeStorage.encryptString(text).toString('base64')}`;
    }
  } catch (error) {
    logger.warn('[seguridad] no se pudo cifrar el secreto', error);
  }
  return `plain:${Buffer.from(text, 'utf8').toString('base64')}`;
}

function decryptSecret(value: string): string {
  const text = String(value || '');
  if (!text) return '';
  try {
    if (text.startsWith('enc:')) {
      return safeStorage.decryptString(Buffer.from(text.slice(4), 'base64'));
    }
    if (text.startsWith('plain:')) {
      return Buffer.from(text.slice(6), 'base64').toString('utf8');
    }
  } catch (error) {
    logger.warn('[seguridad] no se pudo descifrar el secreto', error);
  }
  return '';
}

function credentials(): { sessionId: string; ttTargetIdc: string } {
  return {
    sessionId: decryptSecret(config.sessionIdEncrypted),
    ttTargetIdc: decryptSecret(config.ttTargetIdcEncrypted)
  };
}

function getFishApiKey(): string {
  return decryptSecret(config.fishApiKeyEncrypted);
}

// --- Overlay URLs & sound resolution ---

function soundUrl(sound: SoundFile | null | undefined): string {
  if (!overlayServer || !sound) return '';
  return `http://127.0.0.1:${overlayServer.port}/sounds/${encodeURIComponent(sound.filename)}?token=${overlayServer.token}`;
}

function overlayUrl(): string {
  return overlayServer ? overlayServer.getUrl() : '';
}

function jarUrl(): string {
  return overlayServer ? overlayServer.getJarUrl() : '';
}

function jarTestUrl(): string {
  return overlayServer ? overlayServer.getJarTestUrl() : '';
}

function resolveSound(soundId: string): PlayableSound {
  const loc = activeLocale();
  if (String(soundId || '').startsWith('builtin:')) {
    const key = String(soundId).replace('builtin:', '');
    const meta = getBuiltinSoundMeta(soundId, loc);
    return {
      id: soundId,
      name: meta?.name || key,
      kind: 'builtin',
      key
    };
  }
  const sound = config.sounds.find((item) => item.id === soundId);
  if (!sound) {
    return {
      id: 'builtin:coin',
      name: getBuiltinSoundMeta('builtin:coin', loc)?.name || 'coin',
      kind: 'builtin',
      key: 'coin'
    };
  }
  return {
    id: sound.id,
    name: sound.name,
    kind: 'file',
    url: soundUrl(sound)
  };
}

function updateJarOverlay(): void {
  overlayServer?.setJar(buildPublicJar(config.jar, jarState));
}

function updateOverlayConfig(): void {
  overlayServer?.setConfig({
    accent: config.overlay.accent,
    position: config.overlay.position,
    showGiftImage: config.overlay.showGiftImage,
    durationMs: config.overlay.durationMs,
    masterVolume: Number(config.masterVolume ?? 0.8),
    language: activeLocale()
  });
  updateJarOverlay();
}

// --- State projection ---

function publicState({ includeGifts = true }: { includeGifts?: boolean } = {}): AppState {
  const loc = activeLocale();
  const base = buildPublicConfig(config, jarState, {
    overlayUrl: overlayUrl(),
    encryptionAvailable: isEncryptionAvailable(),
    resolvedLanguage: loc
  });
  const payload: AppState = {
    ...base,
    appVersion: app.getVersion(),
    overlay: {
      ...base.overlay,
      port: overlayServer?.port || base.overlay.port
    },
    jarUrl: jarUrl(),
    jarTestUrl: jarTestUrl(),
    sounds: config.sounds.map((sound) => ({ ...sound, url: soundUrl(sound) })),
    status: tiktok
      ? tiktok.getStatus()
      : { state: 'disconnected', message: t(loc, 'tiktok.status.disconnected') },
    stats: {
      gifts: stats.gifts,
      coins: stats.coins,
      follows: stats.follows,
      shares: stats.shares,
      likes: stats.likes,
      uniqueUsers: stats.uniqueUsers.size
    },
    activity: recentActivity,
    versions: { ...stateVersions },
    whatsNew: pendingWhatsNew
  };
  if (includeGifts) {
    payload.gifts = localizeCatalogForLanguage(getActiveCatalog(), loc);
  }
  return payload;
}

function sendState({ includeGifts = true }: { includeGifts?: boolean } = {}): void {
  if (stateUpdateTimer !== null) {
    clearTimeout(stateUpdateTimer);
    stateUpdateTimer = null;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.ON_STATE, publicState({ includeGifts }));
  }
}

function scheduleStateUpdate(): void {
  if (stateUpdateTimer !== null) return;
  stateUpdateTimer = setTimeout(() => {
    stateUpdateTimer = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.ON_STATE, publicState({ includeGifts: false }));
    }
  }, STATE_COALESCE_MS);
  stateUpdateTimer.unref?.();
}

function sendAlert(alert: AlertPayload): void {
  const hasOverlay = Boolean(overlayServer?.hasAlertOverlayClients());
  const shouldPlayInDashboard =
    Boolean(config.playInDashboard) || (!hasOverlay && Boolean(alert.test));
  if (shouldPlayInDashboard && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.ON_ALERT, { ...alert, hasOverlay });
  }
  overlayServer?.broadcast({ type: 'alert', alert });
}

// --- Activity, stats, and jar event handling ---

function registerActivity(
  event: StreamEvent,
  alert: AlertPayload | null,
  streak: StreakResult | null
): ActivityItem | null {
  if (event.type === 'gift' && streak?.isDuplicateClosing) {
    return null;
  }

  if (!event.test) {
    const userKey = event.userId || event.username || 'anon';
    if (!stats.uniqueUsers.has(userKey)) {
      if (stats.uniqueUsers.size >= MAX_UNIQUE_USERS) {
        const oldestUser = stats.uniqueUsers.values().next().value;
        if (oldestUser !== undefined) stats.uniqueUsers.delete(oldestUser);
      }
      stats.uniqueUsers.add(userKey);
    }
    if (event.type === 'gift') {
      if (streak) {
        if (streak.isNewStreak) stats.gifts += 1;
        const repeatTotal = Math.max(1, Number(event.repeatCount) || 1);
        const coinsPerGift = Math.max(
          0,
          Number(
            event.coinsPerGift ??
              (event.coins ? Math.round(Number(event.coins) / repeatTotal) : 0)
          ) || 0
        );
        stats.coins += coinsPerGift * streak.delta;
      } else if (event.repeatEnd !== false) {
        stats.gifts += 1;
        stats.coins += Number(event.coins || 0);
      }
    } else if (event.type === 'follow') {
      stats.follows += 1;
    } else if (event.type === 'share') {
      stats.shares += 1;
    } else if (event.type === 'like') {
      stats.likes += Number(event.repeatCount || 1);
    }
  }

  const activeStreak =
    event.type === 'gift'
      ? recentActivity.find(
          (item) =>
            item.type === 'gift' &&
            item.repeatEnd === false &&
            (item.userId && event.userId
              ? item.userId === event.userId
              : item.username === (event.username || 'alguien')) &&
            item.giftName === (event.giftName || '')
        )
      : null;

  if (activeStreak) {
    activeStreak.repeatCount = Number(event.repeatCount || 1);
    activeStreak.coins = Number(event.coins || 0);
    activeStreak.repeatEnd = event.repeatEnd !== false;
    activeStreak.createdAt = new Date().toISOString();
    if (alert) {
      activeStreak.played = true;
      activeStreak.soundName = alert.sound?.name || activeStreak.soundName;
    }
    return activeStreak;
  }

  const record: ActivityItem = {
    id: `event_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    msgId: String(event.msgId || ''),
    userId: String(event.userId || ''),
    type: event.type,
    username: event.username || 'alguien',
    displayName: event.displayName || event.username || 'Alguien',
    avatarUrl: event.avatarUrl || '',
    giftName: event.giftName || '',
    giftImageUrl: event.giftImageUrl || '',
    coins: Number(event.coins || 0),
    repeatCount: Number(event.repeatCount || 1),
    comment: event.comment || event.message || '',
    createdAt: new Date().toISOString(),
    played: Boolean(alert),
    soundName: alert?.sound?.name || '',
    test: Boolean(event.test),
    repeatEnd: event.repeatEnd !== false
  };
  recentActivity.unshift(record);
  if (recentActivity.length > MAX_ACTIVITY) recentActivity.length = MAX_ACTIVITY;
  return record;
}

function applyJarGift(
  event: StreamEvent,
  {
    jarDelta,
    jarCoinsAdded,
    jarIsNewStreak
  }: Pick<EventPipelineResult, 'jarDelta' | 'jarCoinsAdded' | 'jarIsNewStreak'>
): void {
  if (event.type !== 'gift' || jarDelta <= 0) return;

  const repeatCountTotal = Math.max(1, Number(event.repeatCount) || 1);
  const coinsPerGift = Math.max(
    0,
    Number(
      event.coinsPerGift ??
        (event.coins ? Math.round(Number(event.coins) / repeatCountTotal) : 0)
    ) || 0
  );

  if (!event.test) {
    if (jarIsNewStreak) {
      jarState.currentGifts += 1;
    }
    jarState.currentCoins += jarCoinsAdded;

    jarState.topDonors = updateTopDonorsList(jarState.topDonors, {
      username: event.username,
      displayName: event.displayName,
      avatarUrl: event.avatarUrl,
      coins: jarCoinsAdded
    });

    const giftLabel = event.giftName || 'Regalo';
    const donorName = event.username || '';
    if (
      !jarIsNewStreak &&
      jarState.recentGifts[0] &&
      jarState.recentGifts[0].name === giftLabel &&
      jarState.recentGifts[0].username === donorName
    ) {
      jarState.recentGifts[0].coins += jarCoinsAdded;
      jarState.recentGifts[0].at = new Date().toISOString();
    } else {
      jarState.recentGifts.unshift({
        name: giftLabel,
        imageUrl: event.giftImageUrl || '',
        coins: jarCoinsAdded,
        username: donorName,
        at: new Date().toISOString()
      });
      jarState.recentGifts = jarState.recentGifts.slice(0, 8);
    }

    jarState = scheduleSaveJarState(app.getPath('userData'), jarState);
    stateVersions.jar += 1;
    updateJarOverlay();
  }

  const value = Math.max(1, coinsPerGift || 1);
  jarEventSeq += 1;
  const jarPayload: JarGiftPayload = {
    id: `jar_${Date.now()}_${jarEventSeq}_${Math.random().toString(36).slice(2, 6)}`,
    giftId: event.giftId || '',
    value,
    giftPictureUrl: event.giftImageUrl || '',
    giftName: event.giftName || 'Regalo',
    repeatCount: jarDelta,
    comboTotal: repeatCountTotal,
    username: event.username || 'alguien',
    displayName: event.displayName || event.username || 'Alguien',
    profilePictureUrl: event.avatarUrl || '',
    coins: jarCoinsAdded,
    test: Boolean(event.test)
  };

  overlayServer?.broadcast({ type: 'coin-jar:gift', ...jarPayload });
}

function processEvent(event: NormalizedEvent | null): AlertPayload | null {
  if (!event) return null;

  if (event.type === 'imDelete') {
    const msgSet = new Set((event.deleteMsgIds || []).map(String));
    const userSet = new Set((event.deleteUserIds || []).map(String));
    if (msgSet.size > 0 || userSet.size > 0) {
      for (let i = recentActivity.length - 1; i >= 0; i -= 1) {
        const item = recentActivity[i];
        if (
          item.type === 'chat' &&
          ((item.msgId && msgSet.has(String(item.msgId))) ||
            (item.userId && userSet.has(String(item.userId))))
        ) {
          recentActivity.splice(i, 1);
        }
      }
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.ON_INCOMING_EVENT, event);
    }
    sendState();
    return null;
  }

  const result = eventPipeline.process(event, {
    rules: config.rules,
    soundsPlayEveryStreak: config.soundsPlayEveryStreak,
    ttsPlayEveryStreak: config.tts.playEveryStreak,
    jarConfig: config.jar
  });

  if (result.alert) {
    sendAlert(result.alert);
  }

  registerActivity(event, result.alert, result.streak);

  if (event.type === 'gift' && result.jarDelta > 0) {
    applyJarGift(event, result);
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    const incomingEvent: StreamEvent =
      event.type === 'gift'
        ? {
            ...event,
            ttsSuppress: result.ttsSuppress,
            ttsStreakDelta: result.ttsStreakDelta
          }
        : event;
    mainWindow.webContents.send(IPC_CHANNELS.ON_INCOMING_EVENT, incomingEvent);
  }

  if (event.test) {
    sendState();
  } else {
    scheduleStateUpdate();
  }

  return result.alert;
}

// --- Overlay server lifecycle ---

function redactUrlToken(rawUrl: string): string {
  return String(rawUrl || '').replace(/([?&]token=)[^&]+/gi, '$1[REDACTED]');
}

async function startOverlayServer(): Promise<void> {
  if (overlayServer) {
    await overlayServer.stop();
    overlayServer = null;
  }
  overlayServer = new OverlayServer({
    overlayDir: overlayAssetsDir,
    sharedDir: sharedAssetsDir,
    soundsDir: soundsDir(app.getPath('userData')),
    token: config.overlay.token,
    port: config.overlay.port,
    logger
  });
  await overlayServer.start();
  overlayServer.setGifts(getActiveCatalog());
  updateOverlayConfig();
  logger.info(`[overlay] ${redactUrlToken(overlayServer.getUrl())}`);
}

function reloadOpenStudioWindows(): void {
  if (jarStudioWindow && !jarStudioWindow.isDestroyed() && jarUrl()) {
    void jarStudioWindow.loadURL(`${jarUrl()}&studio=1&bg=${encodeURIComponent(lastJarStudioBg)}`);
  }
  if (overlayStudioWindow && !overlayStudioWindow.isDestroyed() && overlayUrl()) {
    void overlayStudioWindow.loadURL(
      `${overlayUrl()}&studio=1&bg=${encodeURIComponent(lastOverlayStudioBg)}`
    );
  }
}

async function restartOverlayIfPortChanged(previousPort: number): Promise<void> {
  if (previousPort !== config.overlay.port) {
    try {
      await startOverlayServer();
      stateVersions.settings += 1;
      stateVersions.rules += 1;
      stateVersions.jar += 1;
      reloadOpenStudioWindows();
    } catch (error) {
      logger.error('[overlay] no se pudo reiniciar, volviendo al anterior', error);
      config.overlay.port = previousPort;
      config = saveConfig(app.getPath('userData'), config);
      stateVersions.settings += 1;
      stateVersions.rules += 1;
      stateVersions.jar += 1;
      try {
        await startOverlayServer();
      } catch {
        // Ignorado.
      }
    }
  } else {
    updateOverlayConfig();
  }
}

// --- Settings patch application ---

function applySettings(patch: SettingsPatch | null | undefined): void {
  if (!patch || typeof patch !== 'object') return;

  if (typeof patch.username === 'string') {
    config.username = patch.username.trim().replace(/^@+/, '').trim().slice(0, 80);
  }
  if (typeof patch.autoConnect === 'boolean') config.autoConnect = patch.autoConnect;
  if (patch.masterVolume !== undefined) {
    config.masterVolume = clampNumber(patch.masterVolume, config.masterVolume, 0, 1);
    updateOverlayConfig();
  }
  if (typeof patch.playInDashboard === 'boolean') config.playInDashboard = patch.playInDashboard;
  if (patch.dismissWhatsNew === true) pendingWhatsNew = null;

  if (patch.overlay && typeof patch.overlay === 'object') {
    const overlay = patch.overlay;
    if (typeof overlay.accent === 'string' && /^#[0-9a-f]{6}$/i.test(overlay.accent)) {
      config.overlay.accent = overlay.accent;
    }
    if (overlay.position === 'top' || overlay.position === 'bottom') {
      config.overlay.position = overlay.position;
    }
    if (typeof overlay.showGiftImage === 'boolean') {
      config.overlay.showGiftImage = overlay.showGiftImage;
    }
    if (overlay.durationMs !== undefined) {
      config.overlay.durationMs = Math.round(
        clampNumber(overlay.durationMs, config.overlay.durationMs, 1500, 20_000)
      );
    }
    if (overlay.port !== undefined) {
      config.overlay.port = Math.round(
        clampNumber(overlay.port, config.overlay.port, 1024, 65535)
      );
    }
  }

  if (patch.jar && typeof patch.jar === 'object') {
    config.jar = normalizeJarConfig({
      ...config.jar,
      ...patch.jar
    });
    updateJarOverlay();
  }

  if (patch.tts && typeof patch.tts === 'object') {
    config.tts = normalizeTts({
      ...config.tts,
      ...patch.tts
    });
  } else if (patch.ducking !== undefined || patch.duckingLevel !== undefined) {
    config.tts = normalizeTts({
      ...config.tts,
      ...(patch.ducking !== undefined ? { ducking: Boolean(patch.ducking) } : {}),
      ...(patch.duckingLevel !== undefined ? { duckingLevel: Number(patch.duckingLevel) } : {})
    });
  }

  if (patch.soundsPlayEveryStreak !== undefined || patch.sounds?.playEveryStreak !== undefined) {
    config.soundsPlayEveryStreak =
      patch.sounds?.playEveryStreak !== undefined
        ? Boolean(patch.sounds.playEveryStreak)
        : Boolean(patch.soundsPlayEveryStreak);
  }

  if (patch.theme === 'light' || patch.theme === 'dark' || patch.theme === 'auto') {
    config.theme = patch.theme;
  }

  if (patch.language !== undefined) {
    const prevLoc = activeLocale();
    config.language = normalizeLanguagePreference(patch.language);
    const nextLoc = activeLocale();
    if (nextLoc !== prevLoc) {
      if (isBuiltinDiscordDefault(config.discord.message)) {
        config.discord.message = getDiscordDefaultMessage(nextLoc);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(IPC_CHANNELS.ON_DISCORD_STATUS, discordStatus());
        }
      }
      if (pendingWhatsNew) {
        pendingWhatsNew = getReleaseNotes(pendingWhatsNew.version, nextLoc);
      }
      tiktok?.refreshLocale();
      updateOverlayConfig();
      const userDataDir = app.getPath('userData');
      loadGiftsCatalog(userDataDir, { language: nextLoc });
      overlayServer?.setGifts(localizeCatalogForLanguage(getActiveCatalog(), nextLoc));
      refreshGiftsCatalog(userDataDir, { language: nextLoc })
        .then(() => {
          overlayServer?.setGifts(localizeCatalogForLanguage(getActiveCatalog(), activeLocale()));
          stateVersions.rules += 1;
          sendState();
        })
        .catch(() => {});
    }
  }

  if (typeof patch.sessionId === 'string' && patch.sessionId.trim()) {
    config.sessionIdEncrypted = encryptSecret(patch.sessionId.trim());
  }
  if (typeof patch.ttTargetIdc === 'string' && patch.ttTargetIdc.trim()) {
    config.ttTargetIdcEncrypted = encryptSecret(patch.ttTargetIdc.trim());
  }
  if (patch.clearSession === true) {
    config.sessionIdEncrypted = '';
    config.ttTargetIdcEncrypted = '';
  }

  if (typeof patch.fishApiKey === 'string') {
    const trimmed = patch.fishApiKey.trim();
    config.fishApiKeyEncrypted = trimmed ? encryptSecret(trimmed) : '';
  }
  if (patch.clearFishApiKey === true) {
    config.fishApiKeyEncrypted = '';
  }

  stateVersions.settings += 1;
  if (patch.jar && typeof patch.jar === 'object') stateVersions.jar += 1;
  if (
    (patch.tts && typeof patch.tts === 'object') ||
    patch.ducking !== undefined ||
    patch.duckingLevel !== undefined ||
    patch.soundsPlayEveryStreak !== undefined ||
    patch.sounds?.playEveryStreak !== undefined ||
    typeof patch.fishApiKey === 'string' ||
    patch.clearFishApiKey === true
  ) {
    stateVersions.tts += 1;
  }
  if (
    patch.soundsPlayEveryStreak !== undefined ||
    patch.sounds?.playEveryStreak !== undefined ||
    patch.tts?.playEveryStreak !== undefined
  ) {
    stateVersions.rules += 1;
  }

  config = saveConfig(app.getPath('userData'), config);
  if (patch.theme !== undefined) applyWindowTheme();
}

// --- TikTok QR Login window ---

function setupTikTokLoginSession(): void {
  const loginSession = session.fromPartition(TIKTOK_LOGIN_PARTITION);
  loginSession.setUserAgent(BROWSER_UA);
  if (loginSession.webRequest?.onBeforeRequest) {
    loginSession.webRequest.onBeforeRequest((details, callback) => {
      const reqUrl = String(details?.url || '');
      if (/^(bytedance|tiktok|snssdk\d*):\/\//i.test(reqUrl)) {
        callback({ cancel: true });
        return;
      }
      callback({ cancel: false });
    });
  }
}

async function loginTikTok(): Promise<LoginTikTokResult> {
  if (loginWindow && !loginWindow.isDestroyed()) {
    loginWindow.focus();
    return { ok: false, error: 'Ya hay una ventana de inicio de sesión abierta.' };
  }

  const loginSession = session.fromPartition(TIKTOK_LOGIN_PARTITION);
  loginSession.setUserAgent(BROWSER_UA);
  const win = new BrowserWindow({
    width: 480,
    height: 760,
    minWidth: 380,
    minHeight: 560,
    parent: mainWindow || undefined,
    modal: false,
    show: false,
    autoHideMenuBar: true,
    title: t(activeLocale(), 'dialog.tiktokLoginTitle'),
    icon: appIconPath,
    webPreferences: {
      partition: TIKTOK_LOGIN_PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  loginWindow = win;
  win.webContents.setUserAgent(BROWSER_UA);
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/([a-z0-9-]+\.)?tiktok\.com\//i.test(url)) {
      void win.loadURL(url);
    } else if (/^https:\/\//i.test(url)) {
      shell
        .openExternal(url)
        .catch((error) => logger.warn('[shell] no se pudo abrir URL externa', error));
    }
    return { action: 'deny' };
  });

  const allowOnlyHttps = (event: Electron.Event, url: string): void => {
    if (!/^https:\/\//i.test(url)) event.preventDefault();
  };
  win.webContents.on('will-navigate', allowOnlyHttps);
  win.webContents.on('will-redirect', allowOnlyHttps);
  win.webContents.on('will-frame-navigate', (details) => {
    if (details?.url && !/^https:\/\//i.test(details.url)) {
      details.preventDefault?.();
    }
  });
  void win.loadURL('https://www.tiktok.com/login?lang=es');

  return new Promise<LoginTikTokResult>((resolve) => {
    let finished = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    const finish = (result: LoginTikTokResult): void => {
      if (finished) return;
      finished = true;
      if (timer !== null) clearInterval(timer);
      if (timeout !== null) clearTimeout(timeout);
      loginWindow = null;
      if (!win.isDestroyed()) win.close();
      resolve(result);
    };

    let checking = false;
    const checkCookies = async (): Promise<void> => {
      if (checking || finished) return;
      checking = true;
      try {
        const cookies = await loginSession.cookies.get({ url: 'https://www.tiktok.com' });
        const sessionId = cookies.find((cookie) => cookie.name === 'sessionid')?.value || '';
        const ttTargetIdc = cookies.find((cookie) => cookie.name === 'tt-target-idc')?.value || '';
        if (sessionId) {
          applySettings({ sessionId, ttTargetIdc });
          sendState();
          logger.info('[tiktok] sesión capturada con login QR');
          finish({ ok: true, hasSession: true });
          setTimeout(async () => {
            if (!config.username || !tiktok || tiktok.getStatus().state === 'connected') return;
            try {
              await tiktok.connect({ username: config.username, ...credentials() });
            } catch (error) {
              logger.warn('[tiktok] auto-conexión tras login QR falló', error);
            }
            sendState();
          }, 700);
        }
      } catch (error) {
        logger.warn('[tiktok] no se pudieron leer las cookies del login', error);
      } finally {
        checking = false;
      }
    };

    timer = setInterval(() => {
      void checkCookies();
    }, 1000);
    void checkCookies();
    timeout = setTimeout(
      () =>
        finish({
          ok: false,
          error: 'Tiempo de espera agotado. Cierra la ventana e inténtalo de nuevo.'
        }),
      5 * 60 * 1000
    );

    win.on('closed', () => {
      if (!finished) {
        finished = true;
        if (timer !== null) clearInterval(timer);
        if (timeout !== null) clearTimeout(timeout);
        loginWindow = null;
        resolve({ canceled: true });
      }
    });
  });
}

async function logoutTikTok(): Promise<{ ok: boolean }> {
  const loginSession = session.fromPartition(TIKTOK_LOGIN_PARTITION);
  await loginSession.clearStorageData({ storages: ['cookies'] });
  return { ok: true };
}

// --- Studio chroma windows (Jar & Overlay for TikTok LIVE Studio) ---

function normalizeStudioBg(rawBg: unknown): StudioBg {
  const candidate = String(rawBg || 'green') as StudioBg;
  return VALID_STUDIO_BGS.has(candidate) ? candidate : 'green';
}

function isAllowedStudioUrl(targetUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl);
    const activePort = String(overlayServer?.port || config.overlay.port || 3477);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
      parsed.port === activePort
    );
  } catch {
    return false;
  }
}

function createStudioWindow({
  width,
  height,
  minWidth,
  minHeight,
  title,
  url
}: {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  title: string;
  url: string;
}): BrowserWindow {
  const win = new BrowserWindow({
    width,
    height,
    minWidth,
    minHeight,
    autoHideMenuBar: true,
    transparent: true,
    backgroundColor: '#00000000',
    title,
    icon: appIconPath,
    webPreferences: {
      preload: preloadStudioPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      v8CacheOptions: 'code'
    }
  });

  const guardStudioNavigation = (navEvent: Electron.Event, targetUrl: string): void => {
    if (!isAllowedStudioUrl(targetUrl)) {
      navEvent.preventDefault();
    }
  };
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', guardStudioNavigation);
  win.webContents.on('will-redirect', guardStudioNavigation);
  void win.loadURL(url);
  return win;
}

function openJarStudioWindow(
  bgInput?: StudioBg,
  { focus = true }: { focus?: boolean } = {}
): { ok: boolean; error?: string } {
  const bg = normalizeStudioBg(bgInput ?? lastJarStudioBg);
  const url = jarUrl();
  if (!url) {
    return { ok: false, error: 'El servidor del frasco no está activo. Reinicia TikTato.' };
  }
  if (jarStudioWindow && !jarStudioWindow.isDestroyed()) {
    if (bg !== lastJarStudioBg) {
      lastJarStudioBg = bg;
      void jarStudioWindow.loadURL(`${url}&studio=1&bg=${encodeURIComponent(bg)}`);
    }
    if (focus) jarStudioWindow.focus();
    return { ok: true };
  }
  lastJarStudioBg = bg;
  jarStudioWindow = createStudioWindow({
    width: 560,
    height: 720,
    minWidth: 420,
    minHeight: 540,
    title: 'TikTato · Frasco de donaciones',
    url: `${url}&studio=1&bg=${encodeURIComponent(bg)}`
  });
  jarStudioWindow.on('closed', () => {
    jarStudioWindow = null;
  });
  if (!focus && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.focus();
  }
  return { ok: true };
}

// --- Main dashboard window ---

function resolveThemeBackground(theme: ThemePreference): string {
  const dark = theme === 'dark' || (theme !== 'light' && isNightTime());
  return dark ? THEME_BACKGROUNDS.dark : THEME_BACKGROUNDS.light;
}

function applyWindowTheme(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(resolveThemeBackground(config.theme));
  }
}

function attachSmokeScreenshot(win: BrowserWindow, destPath: string): void {
  win.webContents.once('did-finish-load', () => {
    const targetTab = (process.env.TIKTATO_SMOKE_TAB || '').trim();
    if (targetTab) {
      win.webContents
        .executeJavaScript(`document.getElementById('tab-' + ${JSON.stringify(targetTab)})?.click();`)
        .catch(() => {});
    }
    setTimeout(async () => {
      try {
        const image = await win.webContents.capturePage();
        const dest = path.resolve(destPath);
        fs.writeFileSync(dest, image.toPNG());
        logger.info(`[smoke] captura guardada en ${dest}`);
      } catch (error) {
        logger.error('[smoke] no se pudo capturar la ventana', error);
      } finally {
        app.quit();
      }
    }, 1500);
  });
}

function createWindow(): void {
  const smokeScreenshot = allowDevHarness
    ? (process.env.TIKTATO_SMOKE_SCREENSHOT || '').trim()
    : '';

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: resolveThemeBackground(config.theme),
    show: false,
    autoHideMenuBar: true,
    title: 'TikTato',
    icon: appIconPath,
    webPreferences: {
      preload: preloadMainPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      v8CacheOptions: 'code'
    }
  });

  if (smokeScreenshot) {
    attachSmokeScreenshot(mainWindow, smokeScreenshot);
  }

  mainWindow.webContents.on('console-message', (details) => {
    const level = details?.level ?? 0;
    const message = details?.message ?? '';
    const line = details?.lineNumber ?? 0;
    const sourceId = details?.sourceId ?? '';
    logger.info(`[renderer:${level}] ${message} (${sourceId}:${line})`);
  });
  mainWindow.webContents.on('did-fail-load', (_event, code, description) => {
    logger.error(`[renderer] falló la carga (${code}): ${description}`);
  });

  let initialShowDone = false;
  const showWindow = ({ inactive = false }: { inactive?: boolean } = {}): void => {
    if (initialShowDone) return;
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      initialShowDone = true;
      if (inactive) {
        mainWindow.showInactive();
      } else {
        mainWindow.show();
      }
    }
  };

  const expectedMainFileUrl = pathToFileURL(rendererHtmlPath).href.toLowerCase();
  void mainWindow.loadFile(rendererHtmlPath);

  mainWindow.once('ready-to-show', () => {
    if (whenReadyTimestamp > 0) {
      const startupMs = Date.now() - whenReadyTimestamp;
      logger.info(`[startup] app.whenReady -> ready-to-show: ${startupMs} ms`);
      if (allowDevHarness && process.env.TIKTATO_BENCHMARK) {
        const mainRss = Math.round(process.memoryUsage().rss / 1024 / 1024);
        const rendererPid = mainWindow?.webContents.getOSProcessId
          ? mainWindow.webContents.getOSProcessId()
          : 0;
        console.log(
          `BENCHMARK_RESULT:startup=${startupMs},mainRss=${mainRss},rendererPid=${rendererPid}`
        );
        const waitMs = process.env.TIKTATO_BENCHMARK_WAIT
          ? parseInt(process.env.TIKTATO_BENCHMARK_WAIT, 10)
          : 500;
        setTimeout(() => app.quit(), Number.isFinite(waitMs) ? waitMs : 500);
      }
    }
    showWindow({ inactive: false });
  });

  mainWindow.webContents.once('did-finish-load', () => {
    showWindow({ inactive: true });
  });
  setTimeout(() => {
    showWindow({ inactive: true });
  }, 400);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell
        .openExternal(url)
        .catch((error) => logger.warn('[shell] no se pudo abrir URL externa', error));
    }
    return { action: 'deny' };
  });

  const blockMainNavigation = (navEvent: Electron.Event, targetUrl: string): void => {
    try {
      const parsed = new URL(targetUrl);
      const cleanHref = `${parsed.origin}${parsed.pathname}`.toLowerCase();
      if (parsed.protocol === 'file:' && cleanHref === expectedMainFileUrl) {
        return;
      }
    } catch {
      // URL inválida: bloquear
    }
    navEvent.preventDefault();
  };
  mainWindow.webContents.on('will-navigate', blockMainNavigation);
  mainWindow.webContents.on('will-redirect', blockMainNavigation);

  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// --- IPC security & registration (100% of IPC_CHANNELS) ---

function assertMainFrame(event: IpcMainInvokeEvent | IpcMainEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Ventana principal no disponible.');
  }
  if (event?.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('Origen IPC no autorizado.');
  }
}

function getFishAudioService(): FishAudioService {
  if (!fishAudio) {
    fishAudio = new FishAudioService({
      userDataDir: app.getPath('userData'),
      logger,
      getLocale: activeLocale
    });
  }
  return fishAudio;
}

// --- Discord: aviso al prender el live ---

let discordConnecting = false;

function discordStatus(): DiscordStatus {
  const d = config.discord;
  return {
    connected: Boolean(d.webhookUrl),
    enabled: d.enabled,
    channelName: d.channelName,
    message: d.message,
    mentionEveryone: d.mentionEveryone,
    defaultMessage: getDiscordDefaultMessage(activeLocale())
  };
}

function discordResult(ok: boolean, error?: string): DiscordActionResult {
  return { ok, status: discordStatus(), ...(error ? { error } : {}) };
}

function saveDiscord(): void {
  config = saveConfig(app.getPath('userData'), config);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.ON_DISCORD_STATUS, discordStatus());
  }
}

function markDiscordGone(): void {
  logger.warn(`[discord] ${redactWebhookUrl(config.discord.webhookUrl)} ya no existe; desconectado`);
  config.discord = {
    ...config.discord,
    webhookUrl: '',
    channelName: '',
    lastNotifiedAt: 0,
    lastNotifiedRoomId: ''
  };
  saveDiscord();
}

async function postDiscord(content: string): Promise<{ ok: boolean; error?: string }> {
  const { webhookUrl, mentionEveryone } = config.discord;
  const result = await sendWebhook(webhookUrl, content, { mentionEveryone });
  if (result.gone) {
    markDiscordGone();
    return { ok: false, error: t(activeLocale(), 'discord.err.gone') };
  }
  if (!result.ok) {
    logger.warn(`[discord] envío falló (${redactWebhookUrl(webhookUrl)}): ${result.error}`);
  }
  return { ok: result.ok, error: result.error };
}

function discordMessage(): string {
  const username = config.username;
  return formatLiveMessage(
    config.discord.message,
    { usuario: username, url: liveUrl(username) },
    config.discord.mentionEveryone,
    activeLocale()
  );
}

/** Un único aviso por live (identificado por roomId); reconexiones y updates de viewers no repiten. */
function notifyLiveToDiscord(roomId?: string): void {
  const d = config.discord;
  if (!d.enabled || !d.webhookUrl || !config.username) return;
  const now = Date.now();
  const cleanRoom = String(roomId || '').trim();
  if (!shouldNotify(d.lastNotifiedAt, now, { roomId: cleanRoom, lastNotifiedRoomId: d.lastNotifiedRoomId })) {
    return;
  }
  const previousAt = d.lastNotifiedAt;
  const previousRoom = d.lastNotifiedRoomId;
  d.lastNotifiedAt = now;
  if (cleanRoom) d.lastNotifiedRoomId = cleanRoom;
  config = saveConfig(app.getPath('userData'), config);
  void postDiscord(discordMessage())
    .then((result) => {
      if (!result.ok && config.discord.lastNotifiedAt === now) {
        config.discord.lastNotifiedAt = previousAt;
        config.discord.lastNotifiedRoomId = previousRoom;
        config = saveConfig(app.getPath('userData'), config);
      }
    })
    .catch((error) => logger.warn('[discord] error inesperado al avisar', error));
}

function registerDiscordIpc(
  handleIpc: <TArgs extends unknown[], TResult>(
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: TArgs) => TResult
  ) => void
): void {
  handleIpc(IPC_CHANNELS.DISCORD_STATUS, () => discordStatus());

  handleIpc(IPC_CHANNELS.DISCORD_CONNECT, async () => {
    const loc = activeLocale();
    if (discordConnecting) return discordResult(false, t(loc, 'discord.err.alreadyConnecting'));
    discordConnecting = true;
    try {
      const grant = await connectDiscord({
        openExternal: (url) => shell.openExternal(url),
        locale: loc
      });
      config.discord = {
        ...config.discord,
        webhookUrl: grant.url,
        channelName: grant.name,
        lastNotifiedAt: 0,
        lastNotifiedRoomId: ''
      };
      saveDiscord();
      logger.info(`[discord] conectado (${redactWebhookUrl(grant.url)})`);
      return discordResult(true);
    } catch (error) {
      const message =
        error instanceof DiscordError ? error.message : t(loc, 'discord.err.connectFailed');
      logger.warn(`[discord] conexión falló: ${error instanceof DiscordError ? error.code : 'error'}`);
      return discordResult(false, message);
    } finally {
      discordConnecting = false;
    }
  });

  handleIpc(IPC_CHANNELS.DISCORD_DISCONNECT, () => {
    config.discord = {
      ...config.discord,
      webhookUrl: '',
      channelName: '',
      lastNotifiedAt: 0,
      lastNotifiedRoomId: ''
    };
    saveDiscord();
    return discordResult(true);
  });

  handleIpc(IPC_CHANNELS.DISCORD_TEST, async () => {
    const loc = activeLocale();
    if (!config.discord.webhookUrl) return discordResult(false, t(loc, 'discord.err.connectFirst'));
    const sample = config.username || t(loc, 'discord.testSampleUser');
    const content = formatLiveMessage(
      config.discord.message,
      { usuario: sample, url: liveUrl(sample) },
      false,
      loc
    );
    const result = await postDiscord(t(loc, 'discord.testPrefix', { content }));
    return discordResult(result.ok, result.error);
  });

  handleIpc(IPC_CHANNELS.DISCORD_SET_OPTIONS, (_event, patch?: DiscordOptionsPatch) => {
    const d = config.discord;
    if (typeof patch?.enabled === 'boolean') d.enabled = patch.enabled;
    if (typeof patch?.mentionEveryone === 'boolean') d.mentionEveryone = patch.mentionEveryone;
    if (typeof patch?.message === 'string') {
      d.message = patch.message.trim()
        ? patch.message.slice(0, 1500)
        : getDiscordDefaultMessage(activeLocale());
    }
    saveDiscord();
    return discordResult(true);
  });

  handleIpc(IPC_CHANNELS.DISCORD_SET_WEBHOOK, (_event, url?: string) => {
    if (!isValidWebhookUrl(url)) {
      return discordResult(false, t(activeLocale(), 'discord.err.invalidWebhook'));
    }
    config.discord = {
      ...config.discord,
      webhookUrl: url.trim(),
      channelName: '',
      lastNotifiedAt: 0,
      lastNotifiedRoomId: ''
    };
    saveDiscord();
    return discordResult(true);
  });
}

function registerIpc(): void {
  const handleIpc = <TArgs extends unknown[], TResult>(
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: TArgs) => TResult
  ): void => {
    ipcMain.handle(channel, (event, ...args) => {
      assertMainFrame(event);
      return handler(event, ...(args as TArgs));
    });
  };

  registerDiscordIpc(handleIpc);

  handleIpc(IPC_CHANNELS.APP_BOOTSTRAP, () => publicState());

  handleIpc(IPC_CHANNELS.APP_OPEN_DATA_FOLDER, async () => {
    await shell.openPath(app.getPath('userData'));
    return { ok: true };
  });

  handleIpc(IPC_CHANNELS.SETTINGS_UPDATE, async (_event, patch?: SettingsPatch) => {
    const previousPort = config.overlay.port;
    applySettings(patch);
    await restartOverlayIfPortChanged(previousPort);
    sendState();
    return publicState();
  });

  handleIpc(IPC_CHANNELS.RULES_SAVE, (_event, rules?: AlertRule[]) => {
    const normalized = (Array.isArray(rules) ? rules : [])
      .map((rule, idx) => normalizeRule(rule, idx))
      .filter((rule): rule is AlertRule => rule !== null);
    config.rules = normalized;
    config = saveConfig(app.getPath('userData'), config);
    stateVersions.rules += 1;
    sendState();
    return publicState();
  });

  handleIpc(IPC_CHANNELS.SOUND_IMPORT, async () => {
    if (!mainWindow) return { canceled: true };
    const loc = activeLocale();
    const result = await dialog.showOpenDialog(mainWindow, {
      title: t(loc, 'dialog.addSoundTitle'),
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: t(loc, 'dialog.audioFilterName'),
          extensions: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'webm']
        }
      ]
    });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true };
    const imported: SoundFile[] = [];
    try {
      for (const filePath of result.filePaths) {
        const sound = await importSoundAsync(app.getPath('userData'), filePath);
        config.sounds.push(sound);
        imported.push({ ...sound, url: soundUrl(sound) });
      }
      config = saveConfig(app.getPath('userData'), config);
      stateVersions.rules += 1;
      sendState();
      return { canceled: false, sound: imported[0], sounds: imported };
    } catch (error) {
      if (imported.length > 0) {
        config = saveConfig(app.getPath('userData'), config);
        stateVersions.rules += 1;
        sendState();
      }
      const message = error instanceof Error ? error.message : String(error);
      return { canceled: false, error: message, sounds: imported };
    }
  });

  handleIpc(IPC_CHANNELS.SOUND_DELETE, (_event, soundId?: string) => {
    const sound = config.sounds.find((item) => item.id === soundId);
    if (!sound) return { ok: false, error: t(activeLocale(), 'sound.err.notFound') };
    try {
      deleteSoundFile(app.getPath('userData'), sound);
    } catch (error) {
      logger.warn('[sound] no se pudo borrar el archivo', error);
    }
    config.sounds = config.sounds.filter((item) => item.id !== soundId);
    config.rules = config.rules.map((rule) =>
      rule.soundId === soundId ? { ...rule, soundId: 'builtin:coin' } : rule
    );
    config = saveConfig(app.getPath('userData'), config);
    stateVersions.rules += 1;
    sendState();
    return { ok: true };
  });

  handleIpc(IPC_CHANNELS.GIFTS_REFRESH, async () => {
    const loc = activeLocale();
    await refreshGiftsCatalog(app.getPath('userData'), { language: loc });
    overlayServer?.setGifts(localizeCatalogForLanguage(getActiveCatalog(), loc));
    stateVersions.rules += 1;
    sendState();
    return publicState();
  });

  handleIpc(IPC_CHANNELS.TIKTOK_CONNECT, async (_event, payload: ConnectPayload = {}) => {
    const previousPort = config.overlay.port;
    applySettings({
      username: payload.username,
      sessionId: payload.sessionId,
      ttTargetIdc: payload.ttTargetIdc
    });
    await restartOverlayIfPortChanged(previousPort);
    sendState();
    if (!tiktok) {
      const loc = activeLocale();
      return {
        ok: false,
        error: t(loc, 'tiktok.err.unavailable'),
        status: { state: 'disconnected' as const, message: t(loc, 'tiktok.status.disconnected') }
      };
    }
    try {
      const status = await tiktok.connect({
        username: config.username,
        roomId: payload.roomId,
        ...credentials()
      });
      sendState();
      return { ok: true, status };
    } catch (error) {
      sendState();
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, error: message, status: tiktok.getStatus() };
    }
  });

  handleIpc(IPC_CHANNELS.TIKTOK_DISCONNECT, async () => {
    await tiktok?.disconnect();
    sendState();
    return publicState();
  });

  handleIpc(IPC_CHANNELS.TIKTOK_LOGIN, () => loginTikTok());
  handleIpc(IPC_CHANNELS.TIKTOK_LOGOUT, () => logoutTikTok());

  handleIpc(IPC_CHANNELS.EVENT_TEST, (_event, input?: TestEventInput) => {
    const alert = processEvent(makeTestEvent(input, activeLocale()));
    return { ok: true, alert, state: publicState() };
  });

  handleIpc(IPC_CHANNELS.OVERLAY_COPY, () => {
    const url = overlayUrl();
    clipboard.writeText(url);
    return { ok: true, url };
  });

  handleIpc(IPC_CHANNELS.OVERLAY_OPEN, async () => {
    const url = overlayUrl();
    if (url) {
      await shell.openExternal(`${url}&preview=1`).catch((error) => {
        logger.warn('[shell] no se pudo abrir overlay', error);
      });
    }
    return { ok: true };
  });

  handleIpc(IPC_CHANNELS.OVERLAY_OPEN_STUDIO, (_event, opts?: { bg?: StudioBg }) => {
    const bg = normalizeStudioBg(opts?.bg);
    const url = overlayUrl();
    if (!url) {
      return { ok: false, error: 'El servidor del overlay no está activo. Reinicia TikTato.' };
    }
    if (overlayStudioWindow && !overlayStudioWindow.isDestroyed()) {
      if (bg !== lastOverlayStudioBg) {
        lastOverlayStudioBg = bg;
        void overlayStudioWindow.loadURL(`${url}&studio=1&bg=${encodeURIComponent(bg)}`);
      }
      overlayStudioWindow.focus();
      return { ok: true };
    }
    lastOverlayStudioBg = bg;
    overlayStudioWindow = createStudioWindow({
      width: 800,
      height: 600,
      minWidth: 480,
      minHeight: 360,
      title: 'TikTato - Alertas',
      url: `${url}&studio=1&bg=${encodeURIComponent(bg)}`
    });
    overlayStudioWindow.on('closed', () => {
      overlayStudioWindow = null;
    });
    return { ok: true };
  });

  handleIpc(IPC_CHANNELS.JAR_COPY, () => {
    const url = jarUrl();
    clipboard.writeText(url);
    return { ok: true, url };
  });

  handleIpc(IPC_CHANNELS.JAR_OPEN, async () => {
    const url = jarUrl();
    if (url) {
      await shell.openExternal(`${url}&preview=1`).catch((error) => {
        logger.warn('[shell] no se pudo abrir frasco', error);
      });
    }
    return { ok: true };
  });

  handleIpc(IPC_CHANNELS.JAR_OPEN_STUDIO, (_event, opts?: { bg?: StudioBg }) => {
    return openJarStudioWindow(opts?.bg, { focus: true });
  });

  handleIpc(IPC_CHANNELS.JAR_COPY_TEST, () => {
    const url = jarTestUrl();
    clipboard.writeText(url);
    return { ok: true, url };
  });

  handleIpc(IPC_CHANNELS.JAR_OPEN_TEST, async () => {
    const url = jarTestUrl();
    if (url) {
      await shell.openExternal(url).catch((error) => {
        logger.warn('[shell] no se pudo abrir frasco de prueba', error);
      });
    }
    return { ok: true };
  });

  handleIpc(IPC_CHANNELS.JAR_TEST_GIFT, (_event, sample?: TestEventInput) => {
    const loc = activeLocale();
    const testEvt = makeTestEvent(
      sample || { giftName: t(loc, 'ov.jar.sampleRose'), coins: 1, repeatCount: 1 },
      loc
    );
    if (shouldPassJarFilter(config.jar, testEvt)) {
      const delta = Math.max(1, Number(testEvt.repeatCount) || 1);
      const coinsPerGift = Math.max(0, Number(testEvt.coinsPerGift ?? testEvt.coins ?? 1) || 0);
      applyJarGift(testEvt, {
        jarDelta: delta,
        jarCoinsAdded: coinsPerGift * delta,
        jarIsNewStreak: true
      });
    }
    sendState();
    return { ok: true, state: publicState() };
  });

  handleIpc(IPC_CHANNELS.JAR_RESET, () => {
    eventPipeline.reset();
    jarState = saveJarState(app.getPath('userData'), createDefaultJarState());
    stateVersions.jar += 1;
    updateJarOverlay();
    overlayServer?.broadcast({ type: 'coin-jar:reset' });
    sendState();
    return publicState();
  });

  handleIpc(
    IPC_CHANNELS.TTS_FISH_SET_KEY,
    (_event, payload?: string | { apiKey?: string }) => {
      const raw = typeof payload === 'string' ? payload : payload?.apiKey;
      const trimmed = String(raw || '').trim();
      config.fishApiKeyEncrypted = trimmed ? encryptSecret(trimmed) : '';
      config = saveConfig(app.getPath('userData'), config);
      stateVersions.tts += 1;
      sendState({ includeGifts: false });
      return {
        ok: true,
        hasFishApiKey: Boolean(config.fishApiKeyEncrypted)
      };
    }
  );

  handleIpc(
    IPC_CHANNELS.TTS_FISH_TEST_KEY,
    async (_event, payload?: string | { apiKey?: string }) => {
      const raw = typeof payload === 'string' ? payload : payload?.apiKey;
      const candidate = String(raw || '').trim() || getFishApiKey();
      return getFishAudioService().testApiKey(candidate);
    }
  );

  handleIpc(IPC_CHANNELS.TTS_FISH_LIST_VOICES, async (_event, query?: FishListVoicesQuery) => {
    return getFishAudioService().listVoices({
      ...(query && typeof query === 'object' ? query : {}),
      apiKey: getFishApiKey()
    });
  });

  handleIpc(
    IPC_CHANNELS.TTS_FISH_SYNTHESIZE,
    async (_event, payload?: Partial<FishSynthesizeRequest>) => {
      const req = payload && typeof payload === 'object' ? payload : {};
      return getFishAudioService().synthesize({
        apiKey: getFishApiKey(),
        text: req.text,
        referenceId: req.referenceId,
        model: req.model || config.tts.fishModel,
        speed: req.speed
      });
    }
  );

  handleIpc(IPC_CHANNELS.TTS_FISH_CLEAR_CACHE, async () => {
    return getFishAudioService().clearCache();
  });

  handleIpc(IPC_CHANNELS.UPDATE_CHECK, () => {
    if (!updaterApi) return { ok: false, error: t(activeLocale(), 'update.unavailable') };
    return updaterApi.check();
  });

  handleIpc(IPC_CHANNELS.UPDATE_DOWNLOAD, () => {
    if (!updaterApi) return { ok: false, error: t(activeLocale(), 'update.unavailable') };
    return updaterApi.download();
  });

  handleIpc(IPC_CHANNELS.UPDATE_INSTALL, () => {
    if (!updaterApi) return { ok: false, error: 'Actualizador no disponible en este modo.' };
    return updaterApi.install();
  });

  // One-way IPC: TTS ducking forwarded to OBS / TikTok LIVE Studio alert overlays
  ipcMain.on(IPC_CHANNELS.TTS_DUCKING, (event, payload?: TtsDuckingPayload) => {
    try {
      assertMainFrame(event);
    } catch {
      return;
    }
    const active = Boolean(payload?.active);
    const level = clampNumber(payload?.level, config.tts.duckingLevel, 0, 1);
    overlayServer?.setTtsDucking(active, level);
  });

  // One-way IPC: Studio chroma windows close button (supports both STUDIO_CLOSE and legacy JAR_CLOSE_STUDIO)
  const handleStudioClose = (event: IpcMainEvent): void => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    const isAuthorizedStudioWindow =
      (win === jarStudioWindow || win === overlayStudioWindow) &&
      event.senderFrame === win.webContents.mainFrame;
    if (isAuthorizedStudioWindow) {
      win.close();
    }
  };

  ipcMain.on(IPC_CHANNELS.STUDIO_CLOSE, handleStudioClose);
  ipcMain.on(IPC_CHANNELS.JAR_CLOSE_STUDIO, handleStudioClose);
}

// --- TikTok wiring & startup ---

function wireTikTok(): void {
  tiktok = new TikTokService({ logger, getLocale: activeLocale });
  let lastState: string = 'disconnected';
  tiktok.on('event', (event: NormalizedEvent) => {
    processEvent(event);
  });
  tiktok.on('status', (status) => {
    const prevState = lastState;
    lastState = status.state;
    if (status.state === 'connected') {
      acquireStreamResources();
      if (prevState !== 'connected') {
        notifyLiveToDiscord(status.roomId);
      }
    } else if (status.state === 'disconnected' || status.state === 'error') {
      eventPipeline.reset();
      releaseStreamResources();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.ON_STATUS, status);
    }
    overlayServer?.broadcast({ type: 'status', status });
  });
}

async function bootstrap(): Promise<void> {
  const userDataDir = app.getPath('userData');
  logger = createLogger(userDataDir);
  logger.info(`TikTato ${app.getVersion()} iniciando en ${userDataDir}`);

  const hadConfigBeforeLoad = fs.existsSync(configPath(userDataDir));
  config = loadConfig(userDataDir);
  const loc = activeLocale();
  if (!hadConfigBeforeLoad) {
    config.tts.voiceLanguage = toBcp47Locale(loc);
    config.discord.message = getDiscordDefaultMessage(loc);
  }
  const currentVersion = app.getVersion();
  pendingWhatsNew = resolveWhatsNew({
    previousSeenVersion: config.lastSeenVersion,
    currentVersion,
    isExistingInstall: hadConfigBeforeLoad,
    locale: loc
  });
  if (config.lastSeenVersion !== currentVersion || !hadConfigBeforeLoad) {
    config.lastSeenVersion = currentVersion;
    config = saveConfig(userDataDir, config);
  }
  jarState = loadJarState(userDataDir);
  fishAudio = new FishAudioService({ userDataDir, logger, getLocale: activeLocale });
  loadGiftsCatalog(userDataDir, { language: loc });

  refreshGiftsCatalog(userDataDir, { language: loc })
    .then(() => {
      overlayServer?.setGifts(localizeCatalogForLanguage(getActiveCatalog(), activeLocale()));
      stateVersions.rules += 1;
      sendState();
    })
    .catch((err) => {
      logger.warn('[catalog] no se pudo refrescar el catálogo de regalos', err);
    });

  setupTikTokLoginSession();
  await startOverlayServer();
  wireTikTok();
  registerIpc();
  createWindow();
  if (config.jar.autoOpenStudio) {
    openJarStudioWindow(lastJarStudioBg, { focus: false });
  }
  updaterApi = setupAutoUpdater({ getMainWindow: () => mainWindow, logger, getLocale: activeLocale });

  if (config.autoConnect && config.username) {
    setTimeout(async () => {
      if (!tiktok || !config.username) return;
      try {
        await tiktok.connect({ username: config.username, ...credentials() });
        sendState();
      } catch (error) {
        logger.warn('[tiktok] auto-conexión falló', error);
      }
    }, 1500);
  }
}

process.on('uncaughtException', (error) => {
  logger.error('[process] uncaughtException', error);
  try {
    flushJarStateSave(app.getPath('userData'));
  } catch {
    // Ignorado.
  }
  releaseStreamResources();
  logger.flushSync();
});

process.on('unhandledRejection', (reason) => {
  logger.error('[process] unhandledRejection', reason);
  try {
    flushJarStateSave(app.getPath('userData'));
  } catch {
    // Ignorado.
  }
  logger.flushSync();
});

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app
    .whenReady()
    .then(() => {
      whenReadyTimestamp = Date.now();
      return bootstrap();
    })
    .catch((error) => {
      logger.error('[app] error fatal al iniciar', error);
      logger.flushSync();
      dialog.showErrorBox(
        'TikTato no pudo iniciar',
        String(error instanceof Error ? error.stack || error.message : error)
      );
      app.quit();
    });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('before-quit', () => {
    if (quitting) return;
    quitting = true;
    logger.flushSync();
    try {
      flushJarStateSave(app.getPath('userData'));
    } catch (error) {
      logger.warn('[store] no se pudo volcar jar-state al salir', error);
    }
    logger.flushSync();
    releaseStreamResources();
    tiktok?.disconnect().catch(() => {});
    overlayServer?.stop().catch(() => {});
  });

  app.on('window-all-closed', () => app.quit());
}
