import type { AppLocale, LanguagePreference } from './i18n';

export type { AppLocale, LanguagePreference };

export type EventType = 'gift' | 'follow' | 'share' | 'like' | 'chat' | 'subscribe' | 'join';

export type ThemePreference = 'light' | 'dark' | 'auto';

export type ResolvedTheme = 'light' | 'dark';

export type StudioBg = 'green' | 'dark' | 'blue' | 'magenta' | 'transparent';

export type BuiltinSoundId =
  | 'builtin:coin'
  | 'builtin:chime'
  | 'builtin:pop'
  | 'builtin:sparkle'
  | 'builtin:horn'
  | 'builtin:drum';

export interface BuiltinSoundMeta {
  id: BuiltinSoundId;
  name: string;
  description: string;
}

export interface AlertRule {
  id: string;
  eventType: EventType;
  giftName: string;
  giftId?: string;
  giftImageUrl?: string;
  minCoins: number;
  soundId: string;
  volume: number;
  cooldownSeconds: number;
  enabled: boolean;
  order?: number;
}

export interface SoundFile {
  id: string;
  name: string;
  filename: string;
  mime: string;
  size: number;
  createdAt: string;
  url?: string;
}

export interface PlayableSound {
  id?: string;
  name?: string;
  kind?: 'builtin' | 'file';
  key?: string;
  url?: string;
  volume?: number;
  repeat?: number;
}

export interface AlertSound {
  id: string;
  name: string;
  kind: 'builtin' | 'file';
  key: string;
  url: string;
  volume: number;
  repeat: number;
}

export interface GiftCatalogItem {
  id: string;
  name: string;
  nameEn: string;
  namePt?: string;
  coins: number;
  popular: boolean;
  imageUrl: string;
}

export type OverlayPosition = 'top' | 'bottom';

export interface OverlayConfig {
  port: number;
  token: string;
  position: OverlayPosition;
  accent: string;
  showGiftImage: boolean;
  durationMs: number;
}

export type PublicOverlayConfig = Omit<OverlayConfig, 'token'>;

export interface OverlayRuntimeConfig {
  accent: string;
  position: OverlayPosition;
  showGiftImage: boolean;
  durationMs: number;
  masterVolume: number;
  language?: AppLocale;
}

export type JarGiftFilterType = 'allGifts' | 'minimumValue' | 'selectedGifts';

export type JarRanksOption = 'top3' | 'top5' | 'top10';

export interface JarConfig {
  goalCoins: number;
  accent: string;
  giftType: JarGiftFilterType;
  minimumValue: number;
  selectedGifts: string[];
  xOffset: number;
  yOffset: number;
  scale: number;
  giftScale: number;
  numberOfRanks: JarRanksOption;
  displayRankBadges: boolean;
  displayLeaderboard: boolean;
  showTotalCoins: boolean;
  displayAlert: boolean;
  leaderboardDuration: number;
  alertDuration: number;
  autoOpenStudio: boolean;
}

export interface JarDonor {
  username: string;
  displayName: string;
  avatarUrl: string;
  totalCoins: number;
}

export interface JarRecentGift {
  name: string;
  imageUrl: string;
  coins: number;
  username: string;
  at: string;
}

export interface JarState {
  currentCoins: number;
  currentGifts: number;
  topDonors: JarDonor[];
  recentGifts: JarRecentGift[];
}

export type PublicJar = JarConfig &
  JarState & {
    percent: number;
    completed: boolean;
  };

export interface JarGiftPayload {
  id: string;
  giftId: string;
  value: number;
  giftPictureUrl: string;
  giftName: string;
  repeatCount: number;
  comboTotal: number;
  username: string;
  displayName: string;
  profilePictureUrl: string;
  coins: number;
  test: boolean;
}

export type FishCategory =
  | 'all'
  | 'favorites'
  | 'everyday'
  | 'characters'
  | 'celebrities'
  | 'accents'
  | 'singing'
  | 'self';

export type FishVoiceCategory = 'everyday' | 'characters' | 'celebrities' | 'accents' | 'singing';

export interface FishFavoriteVoice {
  referenceId: string;
  name: string;
  category?: string;
  languages?: string[];
  description?: string;
  sampleAudioUrl?: string;
}

export interface FishVoice {
  id: string;
  referenceId: string;
  name: string;
  category: FishVoiceCategory | string;
  languages: string[];
  tags: string[];
  description: string;
  recommended: boolean;
  sampleAudioUrl: string;
  taskCount?: number;
  source: 'curated' | 'api' | 'favorite' | string;
}

export interface FishListVoicesQuery {
  query?: string;
  category?: FishCategory;
  language?: string;
  page?: number;
  pageSize?: number;
  selfOnly?: boolean;
}

export interface FishListVoicesResult {
  ok: boolean;
  voices: FishVoice[];
  total: number;
  source?: string;
  needsApiKey?: boolean;
  warning?: string;
  error?: string;
}

export interface FishTestKeyResult {
  ok: boolean;
  valid: boolean;
  credit?: string | number | null;
  code?: string;
  error?: string;
}

export interface FishSynthesizeRequest {
  text: string;
  referenceId: string;
  model?: string;
  speed?: number;
}

export interface FishSynthesizeResult {
  ok: boolean;
  audioBase64?: string;
  audioUrl?: string;
  contentType?: string;
  cached?: false | 'memory' | 'disk';
  code?: string;
  error?: string;
}

export type TtsVoiceProvider = 'local' | 'fish';

export interface TtsConfig {
  enabled: boolean;
  chatEnabled: boolean;
  readUsername: boolean;
  giftsEnabled: boolean;
  minCoins: number;
  volume: number;
  voiceProvider: TtsVoiceProvider;
  voiceLanguage: string;
  voiceId: string;
  fishVoiceName: string;
  fishModel: string;
  fishFavoriteVoices: FishFavoriteVoice[];
  ducking: boolean;
  duckingLevel: number;
  antiSpam: boolean;
  playEveryStreak: boolean;
  maxChars: number;
  filterChatByRole: boolean;
  allowModerators: boolean;
  allowSubscribers: boolean;
  allowHighlighted: boolean;
  allowFriends: boolean;
  allowFollowers: boolean;
  allowGifter: boolean;
  minGifterLevel: number;
  allowMember: boolean;
  minMemberLevel: number;
}

export interface DiscordConfig {
  webhookUrl: string;
  channelName: string;
  enabled: boolean;
  message: string;
  mentionEveryone: boolean;
  lastNotifiedAt: number;
  lastNotifiedRoomId: string;
}

export interface DiscordStatus {
  connected: boolean;
  enabled: boolean;
  channelName: string;
  message: string;
  mentionEveryone: boolean;
  defaultMessage: string;
}

export interface AppConfig {
  version: number;
  username: string;
  autoConnect: boolean;
  masterVolume: number;
  playInDashboard: boolean;
  theme: ThemePreference;
  language: LanguagePreference;
  sessionIdEncrypted: string;
  ttTargetIdcEncrypted: string;
  fishApiKeyEncrypted: string;
  overlay: OverlayConfig;
  jar: JarConfig;
  tts: TtsConfig;
  rules: AlertRule[];
  sounds: SoundFile[];
  soundsPlayEveryStreak: boolean;
  discord: DiscordConfig;
  lastSeenVersion: string;
}

export interface PublicConfig {
  version: number;
  username: string;
  autoConnect: boolean;
  masterVolume: number;
  playInDashboard: boolean;
  theme: ThemePreference;
  language: LanguagePreference;
  resolvedLanguage: AppLocale;
  hasSession: boolean;
  hasFishApiKey: boolean;
  encryptionAvailable: boolean;
  overlay: PublicOverlayConfig;
  overlayUrl: string;
  jar: PublicJar;
  tts: TtsConfig;
  rules: AlertRule[];
  sounds: SoundFile[];
  soundsPlayEveryStreak: boolean;
}

export type TikTokConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface TikTokStatus {
  state: TikTokConnectionState;
  username?: string;
  roomId?: string;
  message: string;
  viewerCount?: number;
  paused?: boolean;
  suspended?: boolean;
  reconnecting?: boolean;
  retryIn?: number;
}

export interface SessionStats {
  gifts: number;
  coins: number;
  follows: number;
  shares: number;
  likes: number;
  uniqueUsers: number;
}

export interface ActivityItem {
  id: string;
  msgId: string;
  userId: string;
  type: EventType;
  username: string;
  displayName: string;
  avatarUrl: string;
  giftName: string;
  giftImageUrl: string;
  coins: number;
  repeatCount: number;
  comment: string;
  createdAt: string;
  played: boolean;
  soundName: string;
  test: boolean;
  repeatEnd: boolean;
}

export interface AlertPayload {
  id: string;
  type: EventType;
  username: string;
  displayName: string;
  avatarUrl: string;
  giftId: string;
  giftName: string;
  giftImageUrl: string;
  coins: number;
  repeatCount: number;
  streakDelta: number;
  message: string;
  comment?: string;
  createdAt: string;
  test: boolean;
  ruleId: string;
  sound: AlertSound | null;
  hasOverlay?: boolean;
}

export interface ImDeleteEvent {
  type: 'imDelete';
  timestamp: number;
  deleteMsgIds: string[];
  deleteUserIds: string[];
}

export interface StreamEvent {
  type: EventType;
  timestamp: number;
  msgId: string;
  createTime?: number;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isModerator: boolean;
  isSubscriber: boolean;
  isSuperFan: boolean;
  isFollower: boolean;
  isFriend: boolean;
  isGifter: boolean;
  gifterLevel: number;
  memberLevel: number;
  topViewerRank: number;
  repeatCount: number;
  coins: number;
  groupId?: string;
  giftId?: string;
  giftName?: string;
  giftNameRaw?: string;
  giftImageUrl?: string;
  giftType?: number;
  coinsPerGift?: number;
  repeatEnd?: boolean;
  streakDelta?: number;
  suppressAlert?: boolean;
  ttsSuppress?: boolean;
  ttsStreakDelta?: number;
  comment?: string;
  message?: string;
  isHighlighted?: boolean;
  subMonth?: number;
  test?: boolean;
}

export type NormalizedEvent = ImDeleteEvent | StreamEvent;

export interface StateVersions {
  settings: number;
  rules: number;
  jar: number;
  tts: number;
}

export interface ReleaseNoteItem {
  label: string;
  text: string;
}

export interface ReleaseNotes {
  version: string;
  title: string;
  items: readonly ReleaseNoteItem[];
}

export interface AppState extends PublicConfig {
  appVersion: string;
  jarUrl: string;
  jarTestUrl: string;
  status: TikTokStatus;
  stats: SessionStats;
  activity: ActivityItem[];
  versions: StateVersions;
  gifts?: GiftCatalogItem[];
  whatsNew?: ReleaseNotes | null;
}

export type UpdateStatus =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'available'; version: string; releaseNotes?: string | unknown }
  | { status: 'not-available' }
  | { status: 'downloading'; percent: number }
  | { status: 'ready'; version: string }
  | { status: 'error'; message: string };

export type OverlayWsMessage =
  | { type: 'hello'; config: OverlayRuntimeConfig; jar: PublicJar; gifts: GiftCatalogItem[] }
  | { type: 'config'; config: OverlayRuntimeConfig }
  | { type: 'jar'; jar: PublicJar }
  | { type: 'alert'; alert: AlertPayload }
  | { type: 'status'; status: TikTokStatus }
  | ({ type: 'coin-jar:gift' } & JarGiftPayload)
  | { type: 'coin-jar:reset' }
  | { type: 'tts:duck'; active: boolean; level: number };
