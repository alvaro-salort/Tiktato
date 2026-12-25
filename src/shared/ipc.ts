import type {
  DiscordStatus,
  AlertPayload,
  AlertRule,
  AppState,
  EventType,
  FishListVoicesQuery,
  FishListVoicesResult,
  FishSynthesizeRequest,
  FishSynthesizeResult,
  FishTestKeyResult,
  JarConfig,
  LanguagePreference,
  NormalizedEvent,
  PublicOverlayConfig,
  SoundFile,
  StudioBg,
  ThemePreference,
  TikTokStatus,
  TtsConfig,
  UpdateStatus
} from './types';

export type {
  FishListVoicesQuery,
  FishListVoicesResult,
  FishSynthesizeRequest,
  FishSynthesizeResult,
  FishTestKeyResult
};

export const IPC_CHANNELS = {
  APP_BOOTSTRAP: 'app:bootstrap',
  APP_OPEN_DATA_FOLDER: 'app:open-data-folder',
  SETTINGS_UPDATE: 'settings:update',
  RULES_SAVE: 'rules:save',
  SOUND_IMPORT: 'sound:import',
  SOUND_DELETE: 'sound:delete',
  GIFTS_REFRESH: 'gifts:refresh',
  TIKTOK_CONNECT: 'tiktok:connect',
  TIKTOK_DISCONNECT: 'tiktok:disconnect',
  TIKTOK_LOGIN: 'tiktok:login',
  TIKTOK_LOGOUT: 'tiktok:logout',
  EVENT_TEST: 'event:test',
  OVERLAY_COPY: 'overlay:copy',
  OVERLAY_OPEN: 'overlay:open',
  OVERLAY_OPEN_STUDIO: 'overlay:open-studio',
  JAR_COPY: 'jar:copy',
  JAR_OPEN: 'jar:open',
  JAR_OPEN_STUDIO: 'jar:open-studio',
  JAR_COPY_TEST: 'jar:copy-test',
  JAR_OPEN_TEST: 'jar:open-test',
  JAR_TEST_GIFT: 'jar:test-gift',
  JAR_RESET: 'jar:reset',
  JAR_CLOSE_STUDIO: 'jar:close-studio',
  STUDIO_CLOSE: 'studio:close',
  TTS_DUCKING: 'tts:ducking',
  TTS_FISH_SET_KEY: 'tts:fish-set-key',
  TTS_FISH_TEST_KEY: 'tts:fish-test-key',
  TTS_FISH_LIST_VOICES: 'tts:fish-list-voices',
  TTS_FISH_SYNTHESIZE: 'tts:fish-synthesize',
  TTS_FISH_CLEAR_CACHE: 'tts:fish-clear-cache',
  DISCORD_STATUS: 'discord:status',
  DISCORD_CONNECT: 'discord:connect',
  DISCORD_DISCONNECT: 'discord:disconnect',
  DISCORD_TEST: 'discord:test',
  DISCORD_SET_OPTIONS: 'discord:set-options',
  DISCORD_SET_WEBHOOK: 'discord:set-webhook',
  ON_DISCORD_STATUS: 'discord:status-update',
  UPDATE_CHECK: 'update:check',
  UPDATE_DOWNLOAD: 'update:download',
  UPDATE_INSTALL: 'update:install',
  ON_UPDATE_STATUS: 'update:status',
  ON_ALERT: 'alert',
  ON_INCOMING_EVENT: 'event:incoming',
  ON_STATE: 'state:update',
  ON_STATUS: 'status:update'
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

export type Unsubscribe = () => void;

export interface SettingsPatch {
  username?: string;
  autoConnect?: boolean;
  masterVolume?: number;
  playInDashboard?: boolean;
  theme?: ThemePreference;
  language?: LanguagePreference;
  overlay?: Partial<PublicOverlayConfig>;
  jar?: Partial<JarConfig>;
  tts?: Partial<TtsConfig>;
  ducking?: boolean;
  duckingLevel?: number;
  soundsPlayEveryStreak?: boolean;
  sounds?: { playEveryStreak?: boolean };
  sessionId?: string;
  ttTargetIdc?: string;
  clearSession?: boolean;
  fishApiKey?: string;
  clearFishApiKey?: boolean;
  dismissWhatsNew?: boolean;
}

export interface ConnectPayload {
  username?: string;
  roomId?: string;
  sessionId?: string;
  ttTargetIdc?: string;
}

export interface TestEventInput {
  type?: EventType;
  msgId?: string;
  userId?: string;
  username?: string;
  displayName?: string;
  giftId?: string;
  giftName?: string;
  giftImageUrl?: string;
  coins?: number;
  repeatCount?: number;
  comment?: string;
  message?: string;
  isModerator?: boolean;
  isSubscriber?: boolean;
  isSuperFan?: boolean;
  isFollower?: boolean;
  isFriend?: boolean;
  isGifter?: boolean;
  gifterLevel?: number;
  memberLevel?: number;
  topViewerRank?: number;
  isHighlighted?: boolean;
}

export interface SoundImportResult {
  canceled: boolean;
  sound?: SoundFile;
  sounds?: SoundFile[];
  error?: string;
}

export interface LoginTikTokResult {
  ok?: boolean;
  hasSession?: boolean;
  canceled?: boolean;
  error?: string;
}

export interface TtsDuckingPayload {
  active: boolean;
  level: number;
}

export interface DiscordOptionsPatch {
  enabled?: boolean;
  message?: string;
  mentionEveryone?: boolean;
}

export interface DiscordActionResult {
  ok: boolean;
  error?: string;
  status: DiscordStatus;
}

export interface TiktatoApi {
  bootstrap: () => Promise<AppState>;
  updateSettings: (patch: SettingsPatch) => Promise<AppState>;
  saveRules: (rules: AlertRule[]) => Promise<AppState>;
  importSound: () => Promise<SoundImportResult>;
  deleteSound: (soundId: string) => Promise<{ ok: boolean; error?: string }>;
  refreshGifts: () => Promise<AppState>;
  connect: (payload?: ConnectPayload) => Promise<{ ok: boolean; status: TikTokStatus; error?: string }>;
  disconnect: () => Promise<AppState>;
  loginTikTok: () => Promise<LoginTikTokResult>;
  logoutTikTok: () => Promise<{ ok: boolean }>;
  testEvent: (
    input?: TestEventInput
  ) => Promise<{ ok: boolean; alert: AlertPayload | null; state: AppState }>;
  copyOverlayUrl: () => Promise<{ ok: boolean; url: string }>;
  openOverlay: () => Promise<{ ok: boolean }>;
  openOverlayStudio: (opts?: { bg?: StudioBg }) => Promise<{ ok: boolean; error?: string }>;
  copyJarUrl: () => Promise<{ ok: boolean; url: string }>;
  openJar: () => Promise<{ ok: boolean }>;
  openJarStudio: (opts?: { bg?: StudioBg }) => Promise<{ ok: boolean; error?: string }>;
  copyJarTestUrl: () => Promise<{ ok: boolean; url: string }>;
  openJarTest: () => Promise<{ ok: boolean }>;
  testJarGift: (sample?: TestEventInput) => Promise<{ ok: boolean; state: AppState }>;
  resetJar: () => Promise<AppState>;
  openDataFolder: () => Promise<{ ok: boolean }>;
  setTtsDucking: (payload: TtsDuckingPayload) => void;
  fishSetApiKey: (
    apiKey: string | { apiKey?: string }
  ) => Promise<{ ok: boolean; hasFishApiKey: boolean }>;
  fishTestKey: (apiKey?: string | { apiKey?: string }) => Promise<FishTestKeyResult>;
  fishListVoices: (query?: FishListVoicesQuery) => Promise<FishListVoicesResult>;
  fishSynthesize: (payload: FishSynthesizeRequest) => Promise<FishSynthesizeResult>;
  fishClearCache: () => Promise<{ ok: boolean }>;
  discordStatus: () => Promise<DiscordStatus>;
  discordConnect: () => Promise<DiscordActionResult>;
  discordDisconnect: () => Promise<DiscordActionResult>;
  discordTest: () => Promise<DiscordActionResult>;
  discordSetOptions: (patch: DiscordOptionsPatch) => Promise<DiscordActionResult>;
  discordSetWebhook: (url: string) => Promise<DiscordActionResult>;
  onDiscordStatus: (callback: (status: DiscordStatus) => void) => Unsubscribe;
  checkForUpdates: () => Promise<unknown>;
  downloadUpdate: () => Promise<unknown>;
  installUpdate: () => Promise<{ ok: boolean; error?: string }>;
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => Unsubscribe;
  onAlert: (callback: (alert: AlertPayload) => void) => Unsubscribe;
  onIncomingEvent: (callback: (event: NormalizedEvent) => void) => Unsubscribe;
  onState: (callback: (state: AppState) => void) => Unsubscribe;
  onStatus: (callback: (status: TikTokStatus) => void) => Unsubscribe;
}

export interface TiktatoStudioApi {
  close: () => void;
}

declare global {
  interface Window {
    tiktato?: TiktatoApi;
    tiktatoStudio?: TiktatoStudioApi;
  }
}
